import {readFileSync, writeFileSync} from "node:fs";
import {createHash} from "node:crypto";

const file = name => new URL(name, import.meta.url);
const read = name => readFileSync(file(name), "utf8").replace(/^\uFEFF/, "").trimEnd();
const html = read("dist/index.html");
const scripts = [...html.matchAll(/<script defer src="([^"]+)"><\/script>/g)].map(([,name]) => name);
const online = html.replace(/(href|src)="(style\.css|[\w-]+\.js)"/g, '$1="dist/$2"')
  .replace("</head>", '<meta name="theme-color" content="#142f38">\n<link rel="manifest" href="manifest.webmanifest">\n<link rel="apple-touch-icon" href="icon-192.png">\n<script defer src="pwa.js"></script>\n</head>');
const offline = html.replace('<link rel="stylesheet" href="style.css">', () => "<style>\n" + read("dist/style.css") + "\n</style>")
  .replaceAll(/<script defer src="[^"]+"><\/script>/g, "")
  .replace("</body>", () => "<script>\n" + scripts.map(name => read("dist/" + name)).join("\n") + "\n</script>\n</body>");
writeFileSync(file("index.html"), online + "\n");
writeFileSync(file("尺度-離線版.html"), offline + "\n");

const assets = ["dist/style.css", ...scripts.map(name => "dist/" + name)];
const hash = createHash("sha256");
for(const name of ["index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png", "pwa.js", "service-worker-source.js", ...assets]){
  hash.update(readFileSync(file(name)));
}
const worker = read("service-worker-source.js")
  .replace("BUILD_VERSION", hash.digest("hex").slice(0,16))
  .replace("...BUILD_ASSETS", assets.map(name=>JSON.stringify("./"+name)).join(","));
writeFileSync(file("sw.js"), worker + "\n");
