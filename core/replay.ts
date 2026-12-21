import { isTestPath } from "./guard";
import { parseStack, topRepoFrame, type ErrorSig } from "./stack";

// A backtest bug must look like a production crash: an error thrown from source code,
// not an assertion about a wrong value. Returns null for anything else.
export function crashFromOutput(output: string): ErrorSig | null {
  const sig = parseStack(output);
  if (!sig || /Assert/i.test(sig.type)) return null;
  const top = topRepoFrame(sig);
  if (!top || isTestPath(top.file)) return null;
  return sig;
}
