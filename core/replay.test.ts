import { describe, expect, it } from "vitest";
import { crashFromOutput } from "./replay";

const crash = `
  1) parse
       handles empty input:
     TypeError: Cannot read properties of undefined (reading 'length')
      at parse (/home/daytona/repo/lib/parse.js:12:20)
      at Context.<anonymous> (/home/daytona/repo/test/parse.js:40:5)
`;
const assertion = `
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
      at Context.<anonymous> (/home/daytona/repo/test/parse.js:40:12)
`;
const thrownInTest = `
Error: expected throw
    at Object.<anonymous> (/home/daytona/repo/test/parse.test.js:3:9)
`;

describe("crashFromOutput", () => {
  it("returns the error when it is thrown from source code", () => {
    const sig = crashFromOutput(crash);
    expect(sig?.type).toBe("TypeError");
    expect(sig?.frames[0]).toMatchObject({ file: "lib/parse.js", fn: "parse" });
  });
  it("drops plain assertion failures: nothing crashed in the source", () => {
    expect(crashFromOutput(assertion)).toBeNull();
  });
  it("drops errors whose top repo frame is a test file", () => {
    expect(crashFromOutput(thrownInTest)).toBeNull();
  });
});
