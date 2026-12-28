// Exercise the native Office engine as the employee, without network or a real document.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { globSync, readFileSync } = require('node:fs');
const { inflateSync } = require('node:zlib');

const inputPath = '/tmp/preview.docx';
const outputPath = '/tmp/preview.pdf';
const heading = '可用插件清单';
const body = '审查记录';

execFileSync('python3', ['-B', '-c', `
import zipfile
with zipfile.ZipFile("${inputPath}", "w") as doc:
    doc.writestr("[Content_Types].xml", """<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
    </Types>""")
    doc.writestr("_rels/.rels", """<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
    </Relationships>""")
    doc.writestr("word/document.xml", """<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:rPr><w:rFonts w:eastAsia="Microsoft YaHei"/></w:rPr><w:t>${heading}</w:t></w:r></w:p>
      <w:p><w:r><w:rPr><w:rFonts w:eastAsia="宋体"/></w:rPr><w:t>${body}</w:t></w:r></w:p>
    </w:body></w:document>""")
`]);

async function main() {
  const kits = globSync('/opt/dsh/node_modules/.pnpm/@deepseek-ai+libreoffice-kit@*/node_modules/@deepseek-ai/libreoffice-kit/lib/index.js');
  assert.equal(kits.length, 1);
  const { createConverter } = await import(kits[0]);
  const converter = await createConverter({ timeoutMs: 10_000 });
  try {
    await converter.render({ inputPath, outputPath });
  } finally {
    await converter.dispose();
  }

  // The pinned LibreOffice engine maps missing glyphs to a single repeated character.
  const pdf = readFileSync(outputPath, 'latin1');
  assert(pdf.includes('NotoSansCJKsc'), 'missing Chinese sans-serif font');
  assert(pdf.includes('NotoSerifCJKsc'), 'missing Chinese serif font');
  const maps = [];
  for (const [, id] of pdf.matchAll(/\/ToUnicode (\d+) 0 R/g)) {
    const start = pdf.indexOf('\n' + id + ' 0 obj\n');
    assert.notEqual(start, -1);
    const offset = pdf.indexOf('stream\n', start) + 7;
    maps.push(inflateSync(Buffer.from(pdf.slice(offset, pdf.indexOf('endstream', offset)), 'latin1')).toString());
  }
  for (const character of heading + body) {
    const code = character.codePointAt(0).toString(16).toUpperCase();
    assert(maps.some(map => map.includes('<' + code + '>')), 'Missing PDF mapping for ' + character);
  }
  console.log('PASS Office preview: embedded Chinese fonts and distinct DOCX glyph mappings');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
