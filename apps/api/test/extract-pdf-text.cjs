// Test helper: reads a base64 PDF on stdin and prints { text, pages } as JSON.
// Runs in plain Node because pdf-parse loads pdfjs through a dynamic import that Jest's VM cannot execute.
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  input += chunk;
});
process.stdin.on('end', async () => {
  try {
    const { PDFParse } = require('pdf-parse');
    const parser = new PDFParse({ data: new Uint8Array(Buffer.from(input, 'base64')) });
    const result = await parser.getText();
    await parser.destroy();
    process.stdout.write(JSON.stringify({ text: result.text, pages: result.pages.length }));
  } catch (error) {
    process.stderr.write(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
});
