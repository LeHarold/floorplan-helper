import {readFileSync, writeFileSync} from "node:fs";
const read = name => readFileSync(new URL("dist/" + name, import.meta.url), "utf8").replace(/^\uFEFF/, "").trimEnd();
const html = read("index.html");
const scripts = [...html.matchAll(/<script defer src="([^"]+)"><\/script>/g)].map(([,name]) => name);
const online = html.replace(/(href|src)="(style\.css|[\w-]+\.js)"/g, '$1="dist/$2"');
const offline = html.replace('<link rel="stylesheet" href="style.css">', () => "<style>\n" + read("style.css") + "\n</style>")
  .replaceAll(/<script defer src="[^"]+"><\/script>/g, "")
  .replace("</body>", () => "<script>\n" + scripts.map(read).join("\n") + "\n</script>\n</body>");
writeFileSync(new URL("index.html", import.meta.url), online + "\n");
writeFileSync(new URL("尺度-離線版.html", import.meta.url), offline + "\n");
