import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync("builders/parcel/package.json", "utf8")) as {
  devDependencies: { sass: string };
};
console.log(manifest.devDependencies.sass);
