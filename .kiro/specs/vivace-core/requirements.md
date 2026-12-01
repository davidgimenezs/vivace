# Requirements Document

## Introduction

Vivace is a code animation render engine for computer science and programming education. It enables instructors and students of the Club de Programación FIUNA (CPF) to produce educational video animations of code, data structures, memory models, pointers, UML, and related CS concepts quickly and without writing animation code by hand.

This spec, `vivace-core`, defines the **foundation** of the new Vivace build: a self-contained, portable, install-free desktop application distributed through GitHub releases, plus the underlying rendering, scene, animation, and multi-format output engine that future feature specs will build on.

The foundation targets the following technical direction (confirmed with the product owner):

- **Application shell and distribution:** Tauri 2 desktop app, packaged as portable bundles published via GitHub releases, runnable without a separate installation step or command line.
- **Engine and GUI language:** TypeScript.
- **Rendering:** HTML Canvas 2D, accessed through a renderer abstraction so an alternative backend (for example CanvasKit / Skia-WASM) can replace it later without changing the scene engine.
- **Video encoding:** FFmpeg bundled as a sidecar binary.
- **Authoring model:** GUI-first, driven by a declarative scene and timeline engine underneath.
- **Internationalization:** English and Spanish, with English as the default and fallback locale.
- **Syntax-highlighting validation set:** C, C++, Java, and Python.

This foundation deliberately **excludes** (deferred to later specs): semantic objects (Variable, Pointer, memory cell, call stack), language adapters / source-code parsing, the execution engine, and course-specific content libraries. The legacy Vivace project (in the `Vivace legacy` folder) informs the *design* (layered architecture, logical-unit coordinate space, multi-format output, safe zones, semantic-first philosophy) but its Python code is not reused.

## Glossary

- **Vivace**: The overall code animation product defined across all Vivace specs.
- **Application_Shell**: The Tauri 2 desktop application that hosts the graphical user interface and coordinates the engine, encoder, and file system.
- **Authoring_GUI**: The graphical user interface through which an end user constructs scenes, edits the timeline, and adjusts properties without writing code or using a command line.
- **Scene_Engine**: The subsystem that holds a Scene, its objects, and its Timeline, and computes the visual state of the Scene at any given time.
- **Scene**: A single animation definition consisting of visual objects and a Timeline of animations.
- **Timeline**: The ordered, time-indexed schedule of animations within a Scene.
- **Renderer**: The rendering abstraction that draws the current Scene state to a drawing surface; the foundation provides a Canvas 2D implementation behind this abstraction.
- **Visual_Primitive**: A drawable building block: Text, Shape, Arrow, or Container.
- **Container**: A Visual_Primitive that groups and positions child Visual_Primitives.
- **Code_Block**: A composite Visual_Primitive that displays syntax-highlighted source code with addressable lines and tokens.
- **Animation_System**: The subsystem that interpolates object state over time using easing functions to produce basic animations.
- **Camera**: The subsystem that controls the visible region of a Scene through zoom, pan, and focus.
- **Output_Format**: A named rendering target defined by pixel width, pixel height, and frames per second.
- **Logical_Unit_Space**: A resolution-independent coordinate space with a fixed logical height of 9 units and a logical width derived from the Output_Format aspect ratio.
- **Safe_Zone**: The region of the frame within which critical content remains visible across distribution platforms.
- **Layout_Mode**: The composition strategy (for example horizontal or vertical) selected in response to the active Output_Format orientation.
- **Encoder**: The bundled FFmpeg sidecar binary that converts rendered frames into a video file.
- **Live_Preview**: The in-application view that displays rendered Scene frames for a selected timeline position.
- **Localization_Service**: The subsystem that resolves user-facing text to the active locale.
- **Project_File**: The persisted, serialized representation of a Scene authored in the Authoring_GUI.
- **Build_Pipeline**: The automated developer tooling that builds, tests, and packages Vivace.
- **End_User**: An instructor or student who creates animations using the Authoring_GUI.
- **Contributor**: A developer who builds, tests, or extends Vivace from source.

## Requirements

### Requirement 1: Portable Desktop Application Shell

**User Story:** As an End_User, I want a self-contained desktop application I can download and run without installation or a command line, so that I can start creating animations immediately.

#### Acceptance Criteria

1. THE Application_Shell SHALL make all End_User-facing functionality accessible through its graphical user interface without requiring any command-line input from the End_User.
2. WHEN the End_User launches the Application_Shell from a downloaded portable bundle, THE Application_Shell SHALL start without requiring a separate installation step, without requiring administrator or elevated privileges, and without modifying system-wide configuration.
3. WHEN the End_User launches the Application_Shell from a downloaded portable bundle, THE Application_Shell SHALL display the Authoring_GUI ready for End_User input within 10 seconds.
4. THE Application_Shell SHALL operate using only resources contained within its distributed bundle and the bundled Encoder, without requiring any separately installed runtime or library and without requiring a network connection.
5. THE Application_Shell SHALL provide portable bundles for one or more of Windows, macOS, and Linux, and is not required to support all three platforms in a single release.
6. IF a bundled resource required for startup is missing or unreadable, THEN THE Application_Shell SHALL attempt to display a localized error message that identifies the missing or unreadable resource.
7. IF a bundled resource required for startup is missing or unreadable, THEN THE Application_Shell SHALL halt startup without opening the Authoring_GUI, whether or not the localized error message could be displayed.

### Requirement 2: Distribution via GitHub Releases

**User Story:** As an End_User, I want to obtain Vivace from GitHub releases, so that I can get and update the application from a trusted public location.

#### Acceptance Criteria

1. THE Build_Pipeline SHALL publish, for each operating system that a release supports, one downloadable application bundle as a GitHub release artifact labeled with that release's semantic version identifier.
2. THE Build_Pipeline SHALL assign each release a semantic version identifier conforming to the MAJOR.MINOR.PATCH semantic versioning format.
3. WHEN the Application_Shell starts, THE Application_Shell SHALL display, within the Authoring_GUI, a version identifier equal to the semantic version identifier of the release artifact from which the Application_Shell was obtained.
4. THE Build_Pipeline SHALL publish, for each release artifact, a checksum value computed over that artifact such that the checksum recomputed from an unmodified copy of the artifact equals the published checksum value and the checksum recomputed from a modified copy does not equal the published checksum value.
5. THE Build_Pipeline SHALL assign each published release a semantic version identifier distinct from the semantic version identifier of every previously published release.

### Requirement 3: Internationalization and Localization

**User Story:** As an End_User who works in English or Spanish, I want the application interface in my language, so that I can use Vivace comfortably.

#### Acceptance Criteria

1. THE Localization_Service SHALL support a locale set consisting of English and Spanish and SHALL provide all Authoring_GUI text, error messages, and notifications in each locale of that set.
2. THE Localization_Service SHALL use English as the default and fallback locale for every deployment, regardless of region.
3. IF the active locale lacks a translation for a requested text key, THEN THE Localization_Service SHALL resolve that text key using the English locale.
4. WHEN the End_User selects a locale from the supported locale set, THE Application_Shell SHALL display all currently visible user-facing text in the selected locale within 1 second and without requiring an application restart.
5. THE Localization_Service SHALL resolve every user-facing string through a text key rather than a hard-coded literal.
6. IF a requested text key is absent from both the active locale and the English locale, THEN THE Localization_Service SHALL display the requested text key identifier in place of the text and SHALL record a localized warning that identifies the missing text key.
7. IF a locale outside the supported locale set is requested as the active locale, THEN THE Localization_Service SHALL use the English locale as the active locale and SHALL record a localized warning that identifies the requested unsupported locale.

### Requirement 4: Logical-Unit Coordinate Space

**User Story:** As an End_User, I want object positions to stay consistent when I switch output formats, so that one scene works across landscape, vertical, and square videos.

#### Acceptance Criteria

1. THE Scene_Engine SHALL position Visual_Primitives using Logical_Unit_Space coordinates with a fixed logical height of 9 units.
2. THE Scene_Engine SHALL compute the logical width of the active Output_Format as 9 units multiplied by the Output_Format aspect ratio, where the aspect ratio is the pixel width of the active Output_Format divided by its pixel height.
3. WHEN the Renderer draws a Scene, THE Renderer SHALL map Logical_Unit_Space coordinates to pixel coordinates using a single uniform scale factor equal to the active Output_Format pixel height divided by 9, applied equally to both the horizontal and vertical axes.
4. WHERE two Output_Formats share the same aspect ratio, THE Renderer SHALL map a given Logical_Unit_Space coordinate such that the ratio of its pixel-x coordinate to the frame pixel width and the ratio of its pixel-y coordinate to the frame pixel height are identical in each Output_Format, including when the two Output_Formats have different resolutions.
5. THE Renderer SHALL map the Logical_Unit_Space origin to the pixel coordinate at half the frame pixel width and half the frame pixel height.

### Requirement 5: Multi-Format Output and Layout

**User Story:** As an End_User, I want to render the same scene to YouTube, Shorts/Reels, and square formats, so that I can publish to multiple platforms from one definition.

#### Acceptance Criteria

1. THE Scene_Engine SHALL provide named Output_Formats including a 16:9 landscape target of 1920 by 1080 pixels at 60 frames per second, a 9:16 vertical target of 1080 by 1920 pixels at 30 frames per second, and a 1:1 square target of 1080 by 1080 pixels at 30 frames per second, each defining pixel width, pixel height, and frames per second.
2. WHEN the End_User selects an Output_Format for a Scene, THE Scene_Engine SHALL render that Scene at the selected Output_Format resolution and frame rate.
3. WHILE a vertical Output_Format is active, THE Scene_Engine SHALL expose a vertical Layout_Mode distinct from the horizontal Layout_Mode exposed for a landscape Output_Format, and SHALL NOT expose the horizontal Layout_Mode.
4. THE Scene_Engine SHALL expose, for the active Output_Format, a Safe_Zone region covering the central 80 percent of the frame height and the central 80 percent of the frame width, centered within the frame.
5. WHILE a landscape or a square Output_Format is active, THE Scene_Engine SHALL expose a horizontal Layout_Mode and SHALL NOT expose the vertical Layout_Mode.
6. THE Scene_Engine SHALL designate the 16:9 landscape Output_Format as the default active Output_Format.
7. IF the End_User selects an Output_Format identifier that is not defined, THEN THE Scene_Engine SHALL reject the selection, SHALL leave the currently active Output_Format unchanged, and SHALL return a localized error that lists the available Output_Format identifiers.

### Requirement 6: Visual Primitives

**User Story:** As an End_User, I want basic visual building blocks, so that I can compose the contents of a scene.

#### Acceptance Criteria

1. THE Scene_Engine SHALL provide Text, Shape, Arrow, and Container Visual_Primitives.
2. WHEN the End_User adds a Visual_Primitive to a Scene, THE Scene_Engine SHALL include that Visual_Primitive in subsequent rendered frames of the Scene until the Visual_Primitive is removed.
3. THE Scene_Engine SHALL position each Visual_Primitive in Logical_Unit_Space.
4. WHEN a Container is moved to a Logical_Unit_Space position, THE Scene_Engine SHALL update each child Visual_Primitive position by the same Logical_Unit_Space translation applied to the Container, such that the Logical_Unit_Space offset between each child Visual_Primitive and the Container is unchanged.
5. THE Renderer SHALL draw each Visual_Primitive according to its Logical_Unit_Space position, its opacity in the range 0.0 (fully transparent) to 1.0 (fully opaque), its scale factor in the range from 0.0 to at most 1000.0 where a scale factor of 0.0 renders the Visual_Primitive as invisible without producing an error, and its rotation expressed in degrees in the range 0.0 up to but not including 360.0.
6. WHEN the End_User adds a Visual_Primitive to a Scene, THE Scene_Engine SHALL initialize that Visual_Primitive with a Logical_Unit_Space position at the Logical_Unit_Space origin, an opacity of 1.0, a scale factor of 1.0, and a rotation of 0.0 degrees.
7. WHEN the End_User removes a Visual_Primitive from a Scene, THE Scene_Engine SHALL exclude that Visual_Primitive from all subsequent rendered frames of the Scene.
8. IF the End_User sets a Visual_Primitive opacity outside the range 0.0 to 1.0, or a scale factor at or below 0.0 or above 1000.0, THEN THE Scene_Engine SHALL reject the operation with a localized error identifying the invalid attribute and SHALL retain the previous attribute value of that Visual_Primitive.

### Requirement 7: Code Block with Syntax Highlighting

**User Story:** As an End_User, I want to display syntax-highlighted source code, so that I can present programming examples clearly in animations.

#### Acceptance Criteria

1. THE Code_Block SHALL render source code with syntax highlighting for each language in the supported language set {C, C++, Java, Python}.
2. WHEN the End_User provides source code and a language identifier from the supported language set {C, C++, Java, Python} to a Code_Block, THE Code_Block SHALL apply highlighting corresponding to that language.
3. THE Code_Block SHALL expose each line of its source code as an addressable line by zero-based index ranging from 0 to the line count minus 1, ordered from top to bottom.
4. THE Code_Block SHALL expose each token of its source code as an addressable token identified by its zero-based line index and its zero-based token position within that line, ordered from left to right.
5. WHERE a language identifier outside the supported language set is provided, THE Code_Block SHALL render the source code as unhighlighted plain text while still exposing its addressable lines and tokens.
6. THE Code_Block SHALL preserve the original source code text, including line breaks and indentation, as it was provided.
7. IF a line index or token position outside the addressable range of the Code_Block is requested, THEN THE Code_Block SHALL return a localized error identifying the out-of-range request and SHALL leave the Code_Block content unchanged.
8. WHEN the End_User provides empty source code to a Code_Block, THE Code_Block SHALL expose exactly one addressable line at line index 0 that contains zero addressable tokens, and SHALL return a localized error for any request to a token position on that line or to any line index other than 0.

### Requirement 8: Scene and Timeline Engine

**User Story:** As an End_User, I want to sequence animations on a timeline, so that I can control the order and timing of what happens in a scene.

#### Acceptance Criteria

1. THE Scene_Engine SHALL maintain a Timeline that schedules each animation as an entry with a start time and a duration, both expressed in seconds, where the start time is greater than or equal to 0 seconds.
2. THE Scene_Engine SHALL initialize the current Timeline position of a Scene that has no scheduled entries to 0 seconds.
3. WHEN the End_User schedules an animation to play, THE Scene_Engine SHALL place that animation on the Timeline as an entry whose start time equals the current Timeline position, and SHALL advance the current Timeline position by the animation duration.
4. WHEN the End_User schedules a wait of a given duration, THE Scene_Engine SHALL advance the current Timeline position by that duration in seconds without adding an entry to the Timeline.
5. THE Scene_Engine SHALL compute the total duration of a Scene, in seconds, as the end time of the latest-ending entry on its Timeline, or as 0 seconds when the Timeline has no entries.
6. WHEN the Scene_Engine is queried for a Scene state at a query time that is greater than or equal to 0 seconds and less than or equal to the total Scene duration, THE Scene_Engine SHALL apply every animation whose end time is at or before the query time to its completed state, SHALL apply every animation whose start time is at or before the query time and whose end time is after the query time to its interpolated state, and SHALL leave unaffected every animation whose start time is after the query time.
7. IF the Scene_Engine is queried for a Scene state at a time that is less than 0 seconds or greater than the total Scene duration, THEN THE Scene_Engine SHALL reject the query and SHALL return a localized error indicating that the query time is outside the Scene duration.
8. IF a wait duration or an animation duration is negative, THEN THE Scene_Engine SHALL reject the schedule operation, SHALL NOT add an entry to the Timeline, SHALL leave the current Timeline position unchanged, and SHALL return a localized error indicating that the duration is invalid.

### Requirement 9: Animation System

**User Story:** As an End_User, I want basic animations like fades and movement, so that I can bring scene elements to life.

#### Acceptance Criteria

1. THE Animation_System SHALL provide FadeIn (opacity from 0.0 to the Visual_Primitive target opacity), FadeOut (opacity from the Visual_Primitive start opacity to 0.0), Move (position from a start to a target Logical_Unit_Space position), Scale (scale factor from a start to a target value), Rotate (rotation from a start to a target angle in degrees), and Highlight (a transient emphasis that returns to the start state at the end time) animations that operate on Visual_Primitives.
2. WHEN an animation is evaluated at its start time, THE Animation_System SHALL set the attributes animated by that animation to their start values and SHALL leave the non-animated attributes of the Visual_Primitive unchanged.
3. WHEN an animation is evaluated at its end time, THE Animation_System SHALL set the attributes animated by that animation to their target values and SHALL leave the non-animated attributes of the Visual_Primitive unchanged.
4. WHEN an animation is evaluated at a time strictly between its start time and its end time, THE Animation_System SHALL set each animated attribute to the linear interpolation between its start value and its target value using the easing function applied to the normalized progress fraction computed as (evaluation time minus start time) divided by (end time minus start time).
5. THE Animation_System SHALL produce the same Visual_Primitive state whenever the same animation is evaluated at the same time, independent of the number of prior evaluations and the order of evaluations.
6. THE Animation_System SHALL apply an easing function that maps a normalized progress fraction in the range 0.0 to 1.0 to an eased value in the range 0.0 to 1.0, returning 0.0 at progress 0.0 and 1.0 at progress 1.0.

### Requirement 10: Camera System

**User Story:** As an End_User, I want to zoom and pan across a scene, so that I can direct viewer attention to specific regions.

#### Acceptance Criteria

1. THE Camera SHALL define the visible region of a Scene in Logical_Unit_Space.
2. WHEN the End_User zooms the Camera to a zoom factor between 0.01 and 100 inclusive, THE Renderer SHALL scale the rendered Scene content by that zoom factor relative to a zoom factor of 1.0, such that a zoom factor of 1.0 renders content unscaled and a zoom factor of 2.0 renders content at twice its apparent size.
3. WHEN the End_User pans the Camera to a Logical_Unit_Space position, THE Renderer SHALL center the rendered Scene content on that position while preserving the current Camera zoom factor.
4. THE Camera SHALL initialize with a zoom factor of 1.0 and its center at the Logical_Unit_Space origin, so that the full Logical_Unit_Space of the active Output_Format is visible.
5. IF the End_User sets a zoom factor that is zero, negative, or outside the range 0.01 to 100 inclusive, THEN THE Camera SHALL reject the operation and SHALL preserve the current Camera zoom factor unchanged regardless of whether the localized out-of-range error can be generated or displayed, and SHALL attempt to return a localized error indicating that the zoom factor is out of range. A zoom factor of exactly 100.0 is within range and SHALL be accepted.

### Requirement 11: Video Encoding

**User Story:** As an End_User, I want to export my scene as a video file, so that I can publish it.

#### Acceptance Criteria

1. THE Application_Shell SHALL render each frame of a Scene at the active Output_Format frame rate and SHALL provide the rendered frames to the Encoder.
2. WHEN the End_User exports a Scene, THE Encoder SHALL produce a video file at the selected Output_Format resolution and frame rate.
3. THE Encoder SHALL produce a video file whose duration in frames equals the total Scene duration multiplied by the Output_Format frame rate, rounded to the nearest whole frame.
4. THE Application_Shell SHALL support exporting to MP4 and WebM container formats.
5. WHEN an export completes successfully, THE Application_Shell SHALL report the output file path to the End_User through the Authoring_GUI.
6. IF an export fails for any reason, THEN THE Application_Shell SHALL report a localized failure message and SHALL NOT report an output file path.
7. IF the End_User exports a Scene whose total duration is zero, THEN THE Application_Shell SHALL return a localized error stating that the Scene contains no content to export.
8. IF the Encoder terminates before encoding completes, THEN THE Application_Shell SHALL report a localized encoding-failure message to the End_User.

### Requirement 12: In-Application Live Preview

**User Story:** As an End_User, I want to preview my scene inside the application, so that I can see results without exporting a video.

#### Acceptance Criteria

1. WHEN the End_User selects a position on the Timeline, THE Live_Preview SHALL display the rendered Scene frame for that Timeline position.
2. THE Live_Preview SHALL display the Scene using the active Output_Format aspect ratio.
3. WHEN the End_User changes a Visual_Primitive property in the Authoring_GUI, THE Live_Preview SHALL update the displayed frame to reflect the changed property at the current Timeline position.
4. THE Live_Preview SHALL render through the same Renderer abstraction used to produce exported frames.

### Requirement 13: GUI-Based Scene Authoring

**User Story:** As an End_User, I want to build scenes through a graphical interface, so that I can create animations without writing code.

#### Acceptance Criteria

1. THE Authoring_GUI SHALL allow the End_User to add, select, and remove Visual_Primitives in a Scene through graphical controls.
2. THE Authoring_GUI SHALL allow the End_User to set the position, opacity, scale, and rotation of a selected Visual_Primitive through graphical controls.
3. THE Authoring_GUI SHALL allow the End_User to add animations to the Timeline and to set the duration of each animation through graphical controls.
4. THE Authoring_GUI SHALL allow the End_User to select the active Output_Format for the Scene through graphical controls.
5. THE Authoring_GUI SHALL construct the same Scene_Engine objects whether a Scene is authored through graphical controls or loaded from a Project_File.

### Requirement 14: Project Persistence

**User Story:** As an End_User, I want to save my work and open it again later, so that I can continue editing across sessions without losing scenes.

#### Acceptance Criteria

1. WHEN the End_User saves a Scene, THE Application_Shell SHALL serialize the Scene to a Project_File.
2. WHEN the End_User opens a Project_File, THE Application_Shell SHALL reconstruct the Scene from the Project_File.
3. FOR ALL Scenes authored in the Authoring_GUI, serializing a Scene to a Project_File and then reconstructing a Scene from that Project_File SHALL produce a Scene equivalent to the original Scene (round-trip property).
4. IF a Project_File is malformed or cannot be parsed, THEN THE Application_Shell SHALL return a localized error identifying the Project_File and SHALL leave the current Scene unchanged.
5. THE Application_Shell SHALL record a schema version identifier within each Project_File.

### Requirement 15: Developer Tooling and Contributor Onboarding

**User Story:** As a Contributor from the CPF, I want a clear build, test, and packaging setup, so that I can contribute to Vivace.

#### Acceptance Criteria

1. THE Build_Pipeline SHALL build the Application_Shell from source using a single documented command.
2. THE Build_Pipeline SHALL run the automated test suite using a single documented command.
3. WHEN a change is proposed to the source repository, THE Build_Pipeline SHALL run the automated test suite for that change.
4. THE Build_Pipeline SHALL package portable bundles for Windows, macOS, and Linux from source.
5. THE Application_Shell SHALL display attribution to the Club de Programación FIUNA within the Authoring_GUI.
6. THE source repository SHALL include a license file and contributor setup documentation.
