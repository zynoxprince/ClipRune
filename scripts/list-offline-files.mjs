import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Lists what a browser has to keep so that the studio works without a
 * connection. Next.js runs this at the end of every production build; see
 * `src/lib/offline-copy.ts` for what happens with it.
 */
export async function listOfflineFiles({ projectDir, distDir }) {
  const publicDir = path.join(projectDir, "public");
  const built = await filesIn(path.join(distDir, "static"), "/_next/static");
  const tool = (folder) => filesIn(path.join(publicDir, folder), `/${folder}`);
  const files = {
    version: randomUUID(),
    app: [
      ...built.filter(({ url }) => isUsed(url)),
      ...(await filesIn(publicDir, "", false)).filter(({ url }) =>
        /\.(png|svg)$/.test(url),
      ),
    ],
    tools: {
      mp4: await tool("ffmpeg"),
      // Production builds start classic workers, which need the other engine.
      faces: (await tool("face-framing")).filter(
        ({ url }) => !url.includes("_module_"),
      ),
      speech: await tool("speech-engine"),
    },
  };
  await writeFile(
    path.join(publicDir, "offline-files.json"),
    JSON.stringify(files),
  );
  const megabytes = (list) =>
    `${(list.reduce((sum, { bytes }) => sum + bytes, 0) / 1e6).toFixed(1)} MB`;
  console.log(
    `Listed ${files.app.length} files (${megabytes(files.app)}) for working offline, and ${megabytes(Object.values(files.tools).flat())} for its tools.`,
  );
}

/** Not source maps, fonts for old browsers, or an engine that nothing loads. */
const isUsed = (url) =>
  /\.(css|js|woff2)$/.test(url) &&
  !/\/service-worker\/|\/_[^/]*Manifest\.js$/.test(url);

async function filesIn(folder, address, recursive = true) {
  const entries = await readdir(folder, { withFileTypes: true, recursive });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
  return Promise.all(
    files.map(async (file) => {
      const content = await readFile(file);
      const place = path.relative(folder, file).split(path.sep).join("/");
      return {
        url: `${address}/${place}`,
        bytes: content.length,
        hash: createHash("sha256").update(content).digest("hex").slice(0, 16),
      };
    }),
  );
}
