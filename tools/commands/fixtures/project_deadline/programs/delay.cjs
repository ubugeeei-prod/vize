const ready = process.argv[3];
if (ready) {
  const fs = require("node:fs");
  const pending = ready + ".pending";
  fs.writeFileSync(
    pending,
    JSON.stringify({
      firstPid: Number(process.argv[4]),
      secondPid: process.pid,
      parentPid: process.ppid,
    }),
    { flag: "wx" },
  );
  fs.renameSync(pending, ready);
  // The shared parent deadline must stop this real child, not its own timer.
  setInterval(() => {}, 1000);
} else {
  setTimeout(() => {}, Number(process.argv[2]));
}
