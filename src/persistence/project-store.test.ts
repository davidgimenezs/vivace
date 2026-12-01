// Unit tests for malformed project-file handling (task 14.3).
//
// Validates Requirement 14.4: when a Project_File is malformed or cannot be
// parsed, `deserialize` returns a localized `error.project.malformed` naming the
// file (via `params.file`) and constructs nothing, so any current scene is left
// unchanged. These examples exercise the distinct malformed shapes called out in
// the design's Persistence section and Testing Strategy: non-JSON text, an
// unrecognized schema version, missing required fields, a non-container scene
// root, and prototype-pollution keys (which the JSON reviver strips, leaving the
// remainder malformed and never polluting any prototype).
//
// A round-tripping positive control is included so the malformed assertions are
// meaningful (they fail for the right reason, not because every input errors).

import { describe, it, expect } from "vitest";
import { isErr, isOk } from "@core/index";
import { SceneEngine, TextPrimitive, ContainerPrimitive } from "@engine/index";
import { serialize, deserialize, SCHEMA_VERSION } from "./project-store";

/** Build a small but complete, valid project JSON to derive malformed variants from. */
function validProjectJson(): string {
  const engine = new SceneEngine();
  engine.addPrimitive(null, new TextPrimitive({ id: "t1", text: "hello" }));
  engine.addPrimitive(
    null,
    new ContainerPrimitive({ id: "c1", children: [new TextPrimitive({ id: "t2", text: "nested" })] }),
  );
  return serialize(engine.getScene());
}

/** Parse a valid project, apply `mutate`, and re-stringify into a malformed variant. */
function tampered(mutate: (doc: any) => void): string {
  const doc = JSON.parse(validProjectJson());
  mutate(doc);
  return JSON.stringify(doc);
}

const FILE = "my-animation.vivace";

/** Assert a deserialize result is the localized malformed error naming `file`. */
function expectMalformed(json: string, file: string): void {
  const result = deserialize(json, file);
  expect(isErr(result)).toBe(true);
  if (isErr(result)) {
    expect(result.error.key).toBe("error.project.malformed");
    expect(result.error.params?.file).toBe(file);
  }
}

describe("ProjectStore.deserialize malformed-file handling (Requirement 14.4)", () => {
  it("round-trips a well-formed project (positive control)", () => {
    const json = validProjectJson();
    const result = deserialize(json, FILE);
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      // Re-serializing the reconstructed scene reproduces the document exactly.
      expect(serialize(result.value)).toBe(json);
    }
  });

  it("rejects non-JSON text with a localized error naming the file", () => {
    expectMalformed("this is not json {", FILE);
    expectMalformed("", FILE);
    expectMalformed("42", FILE); // valid JSON, but not a project object
  });

  it("rejects a document with an unrecognized schema version", () => {
    expectMalformed(
      tampered((doc) => {
        doc.schemaVersion = SCHEMA_VERSION + 1;
      }),
      FILE,
    );
    expectMalformed(
      tampered((doc) => {
        delete doc.schemaVersion;
      }),
      FILE,
    );
  });

  it("rejects a document missing required fields", () => {
    // Missing scene object entirely.
    expectMalformed(
      tampered((doc) => {
        delete doc.scene;
      }),
      FILE,
    );
    // Missing the scene background.
    expectMalformed(
      tampered((doc) => {
        delete doc.scene.background;
      }),
      FILE,
    );
    // Missing the root primitive.
    expectMalformed(
      tampered((doc) => {
        delete doc.scene.root;
      }),
      FILE,
    );
    // Missing the timeline.
    expectMalformed(
      tampered((doc) => {
        delete doc.scene.timeline;
      }),
      FILE,
    );
  });

  it("rejects a document whose scene root is not a container", () => {
    expectMalformed(
      tampered((doc) => {
        // A fully valid text primitive as the root: it deserializes, but the
        // root-must-be-a-container guard then rejects it.
        doc.scene.root = {
          id: "not-a-container",
          type: "text",
          position: { x: 0, y: 0 },
          opacity: 1,
          scale: 1,
          rotation: 0,
          text: "I am not a container",
          sizeUnits: 0.5,
          color: { r: 0, g: 0, b: 0, a: 1 },
          fontFamily: "sans-serif",
          bold: false,
          italic: false,
        };
      }),
      FILE,
    );
  });

  it("strips prototype-pollution keys, treats the remainder as malformed, and pollutes nothing", () => {
    // The schema version is smuggled in under `__proto__`; the reviver strips
    // that key, so the top level is left without a real schemaVersion -> the
    // document is malformed and a localized error is returned.
    const polluting = JSON.stringify({
      __proto__: { schemaVersion: SCHEMA_VERSION, polluted: true },
      scene: { polluted: true },
      constructor: { prototype: { polluted: true } },
    });
    expectMalformed(polluting, FILE);

    // No prototype anywhere was polluted by parsing the document.
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("defaults the reported file name to \"project\" when none is given", () => {
    const result = deserialize("not json");
    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.key).toBe("error.project.malformed");
      expect(result.error.params?.file).toBe("project");
    }
  });

  it("does not mutate a current scene when given malformed input", () => {
    // A "current scene" the application already holds; deserialize builds a brand
    // new graph and must not touch external state on failure.
    const engine = new SceneEngine();
    engine.addPrimitive(null, new TextPrimitive({ id: "keep", text: "current work" }));
    const current = engine.getScene();
    const before = serialize(current);

    const result = deserialize("totally malformed", FILE);
    expect(isErr(result)).toBe(true);

    // The current scene is byte-for-byte unchanged, and still the same object.
    expect(serialize(current)).toBe(before);
    expect(engine.getScene()).toBe(current);
    expect(engine.getPrimitive("keep")).toBeDefined();
  });
});
