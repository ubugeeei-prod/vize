import { setTimeout } from "node:timers/promises";

const frames = JSON.parse(process.env.VIZE_RUST_STREAM_FRAMES);
for (const { stream, bytes } of frames) {
  await new Promise((resolve, reject) =>
    process[stream].write(Buffer.from(bytes), (error) => (error ? reject(error) : resolve())),
  );
  await setTimeout(30);
}
process.exitCode = Number(process.env.VIZE_RUST_STREAM_STATUS);
