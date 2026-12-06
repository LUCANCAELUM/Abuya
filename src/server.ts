import fs from "node:fs";
import path from "node:path";
import express from "express";
import { runSource } from "./abuya/interpreter.js";

const ROOT = process.cwd();
const EXAMPLES_DIR = path.join(ROOT, "examples");
const PORT = 3000;

function loadExamples(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const files = fs
      .readdirSync(EXAMPLES_DIR)
      .filter((f) => f.endsWith(".abu"))
      .sort();
    for (const file of files) {
      out[file] = fs.readFileSync(path.join(EXAMPLES_DIR, file), "utf-8");
    }
  } catch {
    // examples directory missing or empty
  }
  return out;
}

const PAGE = `<!doctype html>
<meta charset=utf-8>
<title>Abuya — A Dholuo-Inspired Programming Language</title>
<meta name="description" content="Abuya — A Dholuo-Inspired Programming Language playground and runtime">
<meta property="og:title" content="Abuya">
<meta property="og:description" content="Abuya — A Dholuo-Inspired Programming Language playground and runtime">
<style>body{font:16px system-ui;margin:1rem;max-width:50rem}textarea{width:100%;height:14rem;font:14px monospace}pre{background:#eee;padding:.5rem;white-space:pre-wrap}</style>
<h1>Abuya playground</h1>
<p><select id=lang><option value=en>English</option><option value=luo>Dholuo (PENDING_TRANSLATION)</option></select><select id=ex></select></p>
<p id=lesson></p>
<textarea id=code spellcheck=false></textarea>
<p><button id=run>Run</button></p>
<pre id=out></pre>
<script>
const EX=__EXAMPLES__;
const LESSON={en:"Edit the program and press Run. Keywords are proposed, unverified Dholuo terms.",luo:"PENDING_TRANSLATION: Dholuo lesson text awaits validated translation."};
const ex=document.getElementById('ex'),code=document.getElementById('code'),lang=document.getElementById('lang'),lesson=document.getElementById('lesson');
for(const k of Object.keys(EX)){const o=document.createElement('option');o.textContent=k;ex.appendChild(o)}
function load(){code.value=EX[ex.value]||''}
ex.onchange=load;load();
function tr(){lesson.textContent=LESSON[lang.value]}
lang.onchange=tr;tr();
document.getElementById('run').onclick=async()=>{
  const r=await fetch('/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:code.value})});
  const j=await r.json();
  document.getElementById('out').textContent=(j.stdout||'')+(j.stderr||'')+(j.error||'');
};
</script>`;

const app = express();

app.use((req, res, next) => {
  const len = Number(req.headers["content-length"] || 0);
  if (len > 100_000) {
    res.status(413).json({ error: "program too large" });
    return;
  }
  next();
});

app.use(express.json({ limit: "100kb" }));

app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && typeof err === "object" && "type" in err && (err as { type?: string }).type === "entity.too.large") {
    res.status(413).json({ error: "program too large" });
    return;
  }
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: "bad request" });
    return;
  }
  next(err);
});

app.get("/", (_req, res) => {
  const examples = loadExamples();
  const html = PAGE.replace("__EXAMPLES__", JSON.stringify(examples).replace(/<\//g, "<\\/"));
  res.status(200).type("text/html; charset=utf-8").send(html);
});

app.post("/run", async (req, res) => {
  if (!req.body || typeof req.body.code !== "string") {
    res.status(400).json({ error: "bad request" });
    return;
  }
  const result = await runSource(req.body.code, {
    timeoutSec: 5.0,
    maxOutputBytes: 65536,
    baseDir: EXAMPLES_DIR,
  });
  res.status(200).json(result);
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Abuya playground listening on http://0.0.0.0:${PORT}`);
});
