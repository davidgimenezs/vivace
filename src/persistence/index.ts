// Project persistence: the ProjectStore serialize/deserialize with a versioned,
// round-trippable file format.
//
// Public surface of the `@persistence` module: the `SCHEMA_VERSION` constant,
// the `ProjectStore` class, the standalone `serialize`/`deserialize` functions,
// and the serialized data shapes. Maps a Scene's full authorable state to a
// versioned JSON document and reconstructs an identical object graph from it
// (task 14.1; Requirements 13.5, 14.1, 14.2, 14.4, 14.5).
export {
  SCHEMA_VERSION,
  ProjectStore,
  serialize,
  serializeScene,
  deserialize,
} from "./project-store";
export type {
  ProjectFile,
  SerializedScene,
  SerializedPrimitive,
} from "./project-store";
