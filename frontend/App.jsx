import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ScanRows,
  DayRows,
  MetricCards,
  Exclusions,
  Suggestions,
  PriceChart,
  FocusCards,
  PaperPositions,
  JournalRows,
} from "./Results.jsx";
import {
  SwingScan,
  TradePlan,
  IntradayLab,
  HistoricalReplay,
  ScreenRules,
} from "./Views.jsx";
import { mountDesk } from "./controller.mjs";
import "./dashboard.css";

const views = {
  rows: ScanRows,
  "day-rows": DayRows,
  metrics: MetricCards,
  exclusions: Exclusions,
  "day-suggestions": Suggestions,
  "daily-chart": PriceChart,
  "day-chart": PriceChart,
  "focus-results": FocusCards,
  "paper-book": PaperPositions,
  "journal-entries": JournalRows,
};

export default function App({ data }) {
  const root = useRef(null);
  const [regions, setRegions] = useState({});
  useEffect(() => {
    let active = true;
    const dispose = mountDesk(root.current, data, (id, props) => {
      const target = root.current?.querySelector("#" + id);
      if (active && target)
        setRegions((previous) => ({ ...previous, [id]: { props, target } }));
    });
    return () => {
      active = false;
      dispose();
    };
  }, [data]);
  return (
    <div ref={root}>
      <div className="layout">
        <aside>
          <span className="brand">Swing Desk</span>
          <nav aria-label="Dashboard">
            <a href="#scan" aria-current="page">
              Swing scan
            </a>
            <a href="#plan">Trade plan</a>
            <a href="#intraday">Intraday lab</a>
            <a href="#replay">Historical replay</a>
            <a href="#rules">Screen rules</a>
          </nav>
        </aside>
        <main>
          <SwingScan />
          <TradePlan />
          <IntradayLab />
          <HistoricalReplay data={data} />
          <ScreenRules />
          <footer>
            End-of-day swing snapshot · Research and simulation only
          </footer>
        </main>
      </div>
      {Object.entries(regions).map(([id, { props, target }]) => {
        const View = views[id];
        return createPortal(<View {...props} />, target, id);
      })}
    </div>
  );
}
