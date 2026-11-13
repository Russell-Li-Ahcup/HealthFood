const fs = require("node:fs");
const path = require("node:path");
const sharp = require(require.resolve("sharp", { paths: [require.resolve("next/package.json")] }));

const root = path.resolve(__dirname, "..");
const icons = path.join(root, "public", "icons");
const source = path.join(icons, "icon.svg");

async function main() {
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const bitmaps = await Promise.all(
    sizes.map((size) => sharp(source, { density: 384 }).resize(size, size).png().toBuffer()),
  );
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  for (let i = 0; i < sizes.length; i++) {
    const entry = 6 + i * 16;
    header[entry] = header[entry + 1] = sizes[i] === 256 ? 0 : sizes[i];
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(bitmaps[i].length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += bitmaps[i].length;
  }
  fs.writeFileSync(path.join(icons, "icon.ico"), Buffer.concat([header, ...bitmaps]));
  await sharp(source, { density: 384 }).resize(512, 512).png().toFile(path.join(icons, "icon.png"));
  await sharp(source, { density: 384 }).resize(192, 192).png().toFile(path.join(icons, "icon-192.png"));
  console.log("HealthFood 图标已生成：icon.ico、icon.png");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
