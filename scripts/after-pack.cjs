const fs = require("node:fs");
const path = require("node:path");

/** electron-builder 复制 extraResources 时会跳过 node_modules，打包后内置 Next 因此无法 require('next')。 */
module.exports = async function afterPack(context) {
  const src = path.join(context.packager.projectDir, ".next", "standalone", "node_modules");
  const dest = path.join(context.appOutDir, "resources", "healthfood-server", "node_modules");
  if (!fs.existsSync(src)) {
    throw new Error(`缺少 standalone node_modules：${src}`);
  }
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(src, dest, { recursive: true });
  const nextEntry = path.join(dest, "next", "package.json");
  if (!fs.existsSync(nextEntry)) {
    throw new Error("已拷贝 node_modules，但找不到 next 包");
  }
};
