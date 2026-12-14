import { setTimeout } from "node:timers/promises";

type Frame = { stream: "stdout" | "stderr"; bytes: number[] };

const frames = JSON.parse(process.env.VIZE_RUST_STREAM_FRAMES ?? "[]") as Frame[];
for (const { stream, bytes } of frames) {
  await new Promise<void>((resolve, reject) =>
    process[stream].write(Buffer.from(bytes), (error) => (error ? reject(error) : resolve())),
  );
  await setTimeout(30);
}
process.exitCode = Number(process.env.VIZE_RUST_STREAM_STATUS);
