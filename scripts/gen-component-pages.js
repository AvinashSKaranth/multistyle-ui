// Generates one standalone HTML page per component under docs/components/<slug>.html
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const html = readFileSync('docs/components.html', 'utf8');
const outDir = 'docs/components';
mkdirSync(outDir, { recursive: true });

// Extract all <section role="tabpanel" id="c-..." ...>...</section> blocks
const secRe = /<section role="tabpanel" id="c-([^"]+)" data-title="([^"]+)" data-desc="([^"]*)"(?: data-net="([^"]*)")?>([\s\S]*?)<\/section>/g;
const sections = [];
let m;
while ((m = secRe.exec(html)) !== null) {
  sections.push({ slug: m[1], title: m[2], desc: m[3], net: m[4] || '', body: m[5] });
}

const headMatch = html.match(/^[\s\S]*?<\/head>/);
const headerMatch = html.match(/<header class="topbar"[\s\S]*?<\/header>/);
if (!headMatch || !headerMatch) throw new Error('Could not parse docs/components.html');

const head = headMatch[0]
  .replace(/href="\.\//g, 'href="../')
  .replace(/src="\.\//g, 'src="../');

const topbar = headerMatch[0]
  .replace('href="index.html"', 'href="../index.html"')
  .replace('href="components.html"', 'href="../components.html"');

for (const sec of sections) {
  const navLinks = sections.map((s) =>
    `<li><a href="${s.slug}.html"${s.slug === sec.slug ? ' aria-current="page"' : ''}>${s.title}${s.net ? ' (CDN)' : ''}</a></li>`
  ).join('\n      ');

  const netAlert = sec.net
    ? '<p role="alert" data-type="warning" class="net">Requires network (CDN). The rest of this page works offline.</p>'
    : '';

  const page = `${head.replace(/<title>.*?<\/title>/, `<title>${sec.title} — multistyle-ui</title>`)}
<body data-ms-persist>
<div id="app" x-data="app" @ms:change.document="tick++">
${topbar}
<div class="layout">
<nav id="sidenav" aria-label="Components">
  <ul>
      ${navLinks}
  </ul>
</nav>
<main>
  <h1>${sec.title}</h1>
  <p class="desc">${sec.desc}</p>
  ${netAlert}
  ${sec.body}
</main>
</div>
</div>
</body>
</html>`;

  writeFileSync(`${outDir}/${sec.slug}.html`, page, 'utf8');
}

console.log(`Generated ${sections.length} component pages in ${outDir}/`);
