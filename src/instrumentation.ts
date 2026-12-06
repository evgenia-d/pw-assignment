/** Runs once when the server starts: runs cut off by a restart become `interrupted` (frees the run lock). */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { interruptOnStartup } = await import("./server/runs/startup");
  interruptOnStartup();
}
