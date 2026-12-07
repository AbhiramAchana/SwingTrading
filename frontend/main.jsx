import { createRoot } from "react-dom/client";
import App from "./App.jsx";

const app = createRoot(document.getElementById("root"));

async function loadSnapshot() {
  const embedded = JSON.parse(
    document.getElementById("scan-snapshot").textContent,
  );
  if (embedded) return embedded;
  const response = await fetch("/snapshot.json", { cache: "no-cache" });
  if (!response.ok) throw new Error("Market snapshot could not be loaded.");
  const snapshot = await response.json();
  if (!snapshot?.session || !Array.isArray(snapshot.candidates) || ![undefined, 2].includes(snapshot.schema_version))
    throw new Error("Market snapshot is invalid.");
  return snapshot;
}

app.render(
  <main>
    <h1>Swing Desk</h1>
    <p role="status">Loading market snapshot…</p>
  </main>,
);
loadSnapshot()
  .then((data) => app.render(<App data={data} />))
  .catch((error) => {
    app.render(
      <main>
        <h1>Swing Desk</h1>
        <p role="alert">{error.message}</p>
        <button onClick={() => location.reload()}>Retry</button>
      </main>,
    );
  });
