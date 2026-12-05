import { randomUUID } from "node:crypto";

const instance = randomUUID();
export default defineEventHandler(() => ({ pid: process.pid, instance }));
