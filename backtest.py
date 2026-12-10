"""Daily-bar portfolio simulator with explicit fill ordering and costs."""
import math
from statistics import mean, stdev
from strategy import ema
from nse import compatible_action_basis


def fill_price(bar, trigger, maximum):
    high, opening = bar[0], bar[6]
    if opening > maximum or high < trigger:
        return None
    return max(opening, trigger)


def simulate(sessions, signals, mode="fixed", starting_cash=100_000, rate=.0035, dp=20, adjustments=None, risk_rate=.005, heat_limit=.03, warmup=()):
    close_ema20 = mode == "close-ema20"
    uncapped = mode in ("uncapped-trail", "close-ema20")
    trail_period = 20 if close_ema20 else 10
    cash = starting_cash
    positions, trades = {}, []
    histories = {}
    peak = starting_cash
    drawdown = 0
    pending = []
    equity_curve = []

    def close_part(position, price, quantity):
        nonlocal cash
        revenue = price * quantity * (1-rate/2) - (0 if position.get("dp_date") == date else dp)
        position["dp_date"] = date
        cash += revenue
        position["proceeds"] += revenue
        position["shares"] -= quantity

    history_sessions = [*warmup, *sessions]
    for number, (date, data) in enumerate(sessions):
        prices = data["securities"]
        adjustments = adjustments or {}
        for symbol, position in positions.items():
            factor = adjustments.get((symbol,date))
            if factor:
                bar = prices.get(symbol)
                if not bar or not compatible_action_basis(position["last"],bar[4],bar[6],factor):
                    raise ValueError(f"Unverified price-basis adjustment for open position {symbol} on {date}")
                position["shares"] /= factor
                position["initial_shares"] /= factor
                for key in ("fill","stop","last","t1","t2"):
                    position[key] *= factor
                histories[symbol] = [x*factor for x in histories.get(symbol,[])]

        for symbol in set(positions) | {x["ticker"] for x in pending}:
            if symbol not in positions:
                history = []
                basis = adjustments.get((symbol,date), 1)
                for previous_date, previous in reversed(history_sessions[:len(warmup)+number]):
                    if symbol in previous["securities"]:
                        history.append(previous["securities"][symbol][2] * basis)
                        if len(history) == 3*trail_period-1:
                            break
                        basis *= adjustments.get((symbol,previous_date), 1)
                histories[symbol] = list(reversed(history))
            if symbol in prices:
                histories[symbol].append(prices[symbol][2])
        equity = cash + sum(p["shares"] * p["last"] for p in positions.values())
        for signal in pending:
            symbol = signal["ticker"]
            bar = prices.get(symbol)
            if not bar or (symbol,date) in adjustments or symbol in positions or len(positions) >= signal.get("slots", 6):
                continue
            if signal["industry"] and sum(p["industry"] == signal["industry"] for p in positions.values()) >= 2:
                continue
            fill = fill_price(bar, signal["trigger"], signal["trigger"] + .35*signal["atr"])
            if fill is None or fill <= signal["stop"]:
                continue
            risk = fill - signal["stop"]
            resistance = signal["resistance"]
            if resistance is not None and (resistance-fill)/risk < 1.25:
                continue
            stop_cost = risk + (fill+signal["stop"])*rate/2
            budget = min(equity*risk_rate*signal.get("risk_scale", 1),
                         equity*heat_limit - sum(p["initial_risk"] for p in positions.values()))
            shares = min(math.floor((budget-dp)/stop_cost), math.floor(cash/(fill*(1+rate/2))))
            if "max_position_value" in signal:
                shares = min(shares, math.floor(signal["max_position_value"]/fill))
            if shares <= 0:
                continue
            cost = shares*fill*(1+rate/2)
            cash -= cost
            positions[symbol] = {"industry":signal["industry"],"date":date,"number":number,
                "fill":fill,"stop":signal["stop"],"shares":shares,"initial_shares":shares,"cost":cost,"proceeds":0,
                "initial_risk": shares*stop_cost+dp,"last":fill,
                "t1":min(fill+1.5*risk,resistance) if resistance else fill+1.5*risk,
                "t2":fill+2.5*risk,"partial":False,"trail_armed":False,"exit_next":False,
                "regime":signal.get("regime","Unknown"),"setup":signal.get("setup","Unknown")}
        for symbol, position in list(positions.items()):
            bar = prices.get(symbol)
            if not bar:
                continue
            if number > position["number"] and (symbol,date) not in adjustments and not math.isclose(bar[4], position["last"],abs_tol=.1,rel_tol=.001):
                raise ValueError(f"Unresolved price-basis change for open position {symbol} on {date}")
            high, low, close = bar[:3]
            opening = bar[6]
            stop = position["stop"]
            position["last"] = close
            age = number-position["number"]+1
            price, reason = None, None
            if position["exit_next"]:
                price, reason = opening, "trail"
            elif number > position["number"] and opening <= stop:
                price, reason = opening, "gap stop"
            elif low <= stop:
                price, reason = stop, "stop"
            elif mode == "fixed" and high >= position["t2"]:
                price, reason = position["t2"], "T2"
            elif mode == "hybrid":
                if not position["partial"] and high >= position["t1"] and position["shares"] >= 2:
                    close_part(position, position["t1"], position["shares"]//2)
                    position["partial"] = True
                    remaining = position["shares"]
                    breakeven = (position["cost"] - position["proceeds"] + dp) / (remaining * (1-rate/2))
                    position["stop"] = max(stop, breakeven)
                if high >= position["t2"]:
                    price, reason = position["t2"], "T2"
            elif mode in ("single-trail", "uncapped-trail", "close-ema20"):
                if not uncapped and high >= position["t2"]:
                    price, reason = position["t2"], "T2"
                elif not position["trail_armed"] and (close if close_ema20 else high) >= position["fill"]+1.25*(position["fill"]-stop):
                    position["trail_armed"] = True
                    position["stop"] = (position["cost"]+dp)/(position["shares"]*(1-rate/2))
            max_age = (60 if close_ema20 else 40 if uncapped else 20) if position["trail_armed"] else (20 if mode == "hybrid" else 10)
            if price is None and age >= max_age:
                price, reason = close, "time"
            if price is None and (position["partial"] or position["trail_armed"]) and len(histories[symbol]) >= trail_period and close < ema(histories[symbol][-3*trail_period:],trail_period):
                position["exit_next"] = True
            if price is not None:
                close_part(position, price, position["shares"])
                pnl = position["proceeds"] - position["cost"]
                trades.append({"ticker":symbol,"entry":position["date"],"exit":date,
                    "pnl":pnl,"r":pnl/position["initial_risk"],"reason":reason,"regime":position["regime"],
                    "setup":position["setup"],"holding_sessions":age})
                del positions[symbol]
        equity = cash + sum(p["last"]*p["shares"] for p in positions.values())
        peak = max(peak,equity)
        drawdown = max(drawdown,1-equity/peak)
        equity_curve.append([date, round(equity,2)])
        pending = signals.get(date, [])
    winners = [t["r"] for t in trades if t["r"] > 0]
    losers = [t["r"] for t in trades if t["r"] < 0]
    def average(values):
        return mean(values) if values else None
    positive = sum(t["pnl"] for t in trades if t["pnl"] > 0)
    negative = -sum(t["pnl"] for t in trades if t["pnl"] < 0)
    breakdowns = {}
    for field in ("regime", "setup", "reason"):
        groups = {}
        for trade in trades:
            groups.setdefault(trade[field], []).append(trade)
        breakdowns["by_" + field] = {
            label: {"trades": len(group), "expectancy_r": mean(t["r"] for t in group),
                    "pnl": round(sum(t["pnl"] for t in group), 2)}
            for label, group in sorted(groups.items())
        }
    closed_pnl = positive - negative
    partial_pnl = sum(
        p["proceeds"] - p["cost"] * (1 - p["shares"] / p["initial_shares"])
        for p in positions.values()
    )
    realized = closed_pnl + partial_pnl
    ending_equity = equity_curve[-1][1]
    first_index = sessions[0][1].get("index")
    last_index = sessions[-1][1].get("index")
    benchmark_return = last_index[2]/first_index[2]-1 if first_index and last_index else None
    loss_streak = longest_loss_streak = 0
    for trade in trades:
        loss_streak = loss_streak + 1 if trade["r"] < 0 else 0
        longest_loss_streak = max(longest_loss_streak, loss_streak)
    trade_r = [trade["r"] for trade in trades]
    expectancy = average(trade_r)
    interval = None
    if len(trade_r) > 1:
        margin = 1.96 * stdev(trade_r) / math.sqrt(len(trade_r))
        interval = [expectancy - margin, expectancy + margin]
    price_benchmarks = {}
    for name in ("nifty 500", "nifty midcap 150"):
        start = sessions[0][1].get("indices", {}).get(name)
        end = sessions[-1][1].get("indices", {}).get(name)
        price_benchmarks[name] = end/start-1 if start and end else None
    return {"starting_equity":starting_cash,"closed_pnl":round(closed_pnl,2),
            "partial_pnl":round(partial_pnl,2),"realized_pnl":round(realized,2),
            "open_mtm":round(ending_equity-starting_cash-realized,2),
            "benchmark_start":sessions[0][0],"benchmark_return":benchmark_return,
            "strategy_return":ending_equity/starting_cash-1,
            "closed_trades":len(trades),"open_positions":len(positions),"win_rate":len(winners)/len(trades) if trades else None,
            "expectancy_r":expectancy,"average_win_r":average(winners),
            "average_loss_r":average(losers),"profit_factor":positive/negative if negative else None,
            "max_drawdown":drawdown,"ending_equity":equity_curve[-1][1],**breakdowns,
            "longest_loss_streak":longest_loss_streak,"holding_sessions_avg":average([t["holding_sessions"] for t in trades]),
            "expectancy_iid_95":interval,"price_benchmarks":price_benchmarks,
            "trades":trades,"equity":equity_curve}
