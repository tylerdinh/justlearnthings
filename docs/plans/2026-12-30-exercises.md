# Exercises in lessons

Phase 3 complete · Teacher tool and pending lesson state · Automated tests only

An exercise asks the learner to make something in their own development environment and return evidence to the teacher. It belongs to a lesson step. A practice set remains a separate activity.

## Confirmed decisions

- The teacher can assign an exercise when a lesson step calls for hands-on work or when the learner requests one.
- Learners can return individual files or a ZIP. Review is source-based.
- Meeting the requirements passes the step. Otherwise the learner can revise and resubmit the same assignment.

- The learner downloads a ZIP with a reproducible project setup, starter files with specific TODOs, and a README.
- The teacher keeps a separate reference implementation and evaluates submitted source against the assignment. The review includes code style and best practices.
- JLT never installs assignment dependencies, runs a build, executes tests or imports submitted code. Test output provided by the learner is evidence reported by the learner. Neither the starter nor the reference is execution-verified by JLT.

## Phase 1 contract

- Any language can use UTF-8 text projects, including Python, C, C++, Java, JavaScript, TypeScript, HTML/CSS, Go and Rust. Binary files are excluded. Declare environment files using their project-relative paths. Use an empty list if no build or dependency file is needed.
- Each starter project, reference file set and submission allows 32 files, 128 KiB per file and 512 KiB of uncompressed file content in total. The generated README counts toward the starter limits.
- The serialized review input is capped at 64 KiB, including requirements, rubric, requested starter and solution files, submission and optional output. Reject overflow without truncation. Keep unrelated fixtures out of the review.
- Keep every attempt and review until lesson deletion. Each call occurrence owns an immutable assignment. Store the private record under `exercises/<chatId>/<exerciseId>.json` in the data folder. The public view includes the requested paths and review history, while submitted source and references stay out of the transcript.
- The ZIP contains `README.md` and starter files at their declared paths. The reference replaces the editable files in the starter project for comparison. Package checks validate structure. The writer and later manual checks still need to establish that the setup instructions and reference work.

## Phase 2 writer

`generateExercise` in `src/server/exercise-generation.ts` takes the lesson call occurrence and a brief with a goal, language, learner level and optional constraints. The configured Main model receives the brief through an isolated writer with only the `submit_exercise` tool. Validation failures can be corrected within six turns. The optional step callback reports usage and model identity. The writer excludes private output from background diagnostic capture.

The writer checks that reference replacements cover exactly the requested files and that a reference-sized submission fits the review budget. It rejects a starter file identical to a complete solution. These checks cannot establish correctness or detect every possible disclosure. A completed call can be reopened without another model request. Only the public assignment view goes back to the caller.

Two synthetic briefs passed on their first submissions. In disposable directories outside JLT, the Python 3.11 binary search starter failed the expected checks and its reference passed all five unit tests. Both TypeScript run-length encoding projects compiled. The starter failed a nonempty-input assertion and the reference passed the public checks. No learner code was run.

## Phase 3 lesson integration

Only tests opt into the exercise tool. Ordinary chat requests supply no exercise engine, so the teacher receives neither the exercise tool nor its instructions. There is no exercise card or public retry endpoint yet.

- With the tool enabled, a teacher can assign one exercise in either lesson mode. The tool validates the plan node and pauses the turn. The writer starts after the public brief has been saved and any parked dismissal applied. This gives the assignment a durable occurrence ID and keeps generation outside the tool timeout.
- The saved brief blocks ordinary answers and background wake turns. Side chat can give hints from the public goal and language. Skipping resolves the question without passing the step. The lesson position follows the exercise node.
- The server reports `writing`, `ready` or `retry`. An interrupted or failed writer leaves a retryable brief. Requests for the same occurrence share an active writer. Opening a saved assignment does not generate a new one.
- Writer calls contribute to the lesson total and carry the exercise ID and stage. Phase 4 will display the generation cost. Phase 5 will use Main for source review and display its cost separately while including it in the lesson total.

## Proposed flow

```mermaid
sequenceDiagram
    participant T as Lesson teacher
    participant W as Exercise writer
    participant S as Lesson storage
    participant L as Learner
    participant R as Source reviewer
    T->>W: Step, goal, learner level and constraints
    W->>S: Validated assignment and private evaluation materials
    S-->>L: Exercise card and starter ZIP
    L->>L: Edit files and run local checks
    L->>S: Submit requested work
    S->>R: Assignment, reference, rubric and submission
    R->>S: Structured findings and evidence
    S-->>L: Review in the lesson
    S-->>T: Public review and next action
```

### Assignment and download

Use the existing Main model and the structured submission pattern in `src/agent/subagents/submit-agent.ts` for the writer. The teacher supplies a short brief tied to a valid plan node. Keep the writer's tool inputs and outputs outside the streamed lesson. Generate the starter and solution together so they share an interface. Reject incomplete packages before offering a download. Preserve the original assignment across refreshes, repeated downloads and review attempts.

**Example project** for a Python lesson on searching a sorted list

```text
binary-search/
  README.md
  pyproject.toml
  search.py
  tests/test_search.py
```

The starter gives the function signature and TODOs for maintaining the search interval and handling absent values. Public tests cover an empty list, a boundary match and a missing value. The private solution includes a complete implementation. The rubric accepts iterative and recursive approaches that meet the requirements.

| README section | Example content |
| --- | --- |
| Goal | Find an item in a sorted list in logarithmic time. |
| Setup | Require Python 3.11+, use the standard library and run commands from the project root. |
| Implement | Complete `find_index(values, target)` in `search.py`. Return any matching index or `-1` if absent. Leave the input unchanged. |
| Check locally | Run `python -m unittest discover -s tests`. Explain what the tests cover. |
| Return for review | Submit `search.py` and include local test results if available. |

Use the language's normal dependency declarations and build files, including versions and any external prerequisites. Supply fixtures and public tests when needed. A ZIP contains the files needed to set up the project, without vendoring a compiler, installed packages or virtual environment. Document any downloads required. Keep setup commands consistent with the included files.

## Proposed data contract

| Record | Minimum information | Visibility |
| --- | --- | --- |
| Assignment | Stable ID, lesson ID, plan node ID, originating tool call occurrence, version, title, goal, requirements, setup, check instructions, requested paths and starter files | Public summary in chat, starter files in download |
| Evaluation materials | Assignment version, complete solution files, criteria keyed to published requirements, edge cases and acceptable alternatives | Server-side writer and reviewer only |
| Attempt | Assignment version, attempt ID, submission time, accepted paths and source text, optional reported output | Lesson-scoped storage, explicit review input |
| Review | Attempt ID, findings by requirement, evidence locations, required corrections, style suggestions, summary and outcome | Learner and teacher |

Use the same structured requirements and requested paths to render the README and submission checklist. Validate unique portable relative paths, required files, TODOs, reference coverage of editable files, and rubric links to published requirements. Store text files as path and content pairs. Build the download from an explicit list of public files. Reuse the ZIP writer in `src/server/anki-package.ts` if extracted without changing Anki output. ZIP writing and reading need separate validation.

### Storage and trust boundaries

- Scope every lookup to the lesson and assignment. Keep private records outside the serialized chat. The ordinary chat GET in `app/api/chats/[id]/route.ts` returns most of the record, and live tool calls can reach the client before persistence. Never put solution files in teacher tool arguments, public results, logs, exports or graph extraction inputs.
- Use a dedicated reviewer with no filesystem, network or execution tools. Treat file contents, comments and test reports as untrusted evidence. Return a constrained public review, never a reference file dump. The teacher gets the review for follow-up. Reviewers may use the configured model provider, so explain what code will be sent before submission.
- Only accept requested source and evidence files. Reject ambiguous paths, duplicates, traversal, links, binary content and oversized input. Bound file counts, bytes and model context before review. Show missing work or invalid uploads as correctable input errors. Never silently truncate a submission or grade missing evidence as a failed solution.
- Keep assignment, attempt and review records across app restarts. Make duplicate submissions and retries idempotent. Reject stale or cross-lesson requests. Coordinate cleanup with `deleteChatSession` and bulk deletion. Test that the learner ZIP and ordinary client responses exclude private fixture markers. Local storage separation does not prevent a machine owner from inspecting files.

## Lesson integration sequence

1. **Assign.** Register a teacher-only `exercise` tool in `src/agent/tools.ts` and gate it on a plan in `src/agent/teacher-agent.ts`. Offer it alongside quizzes and explanations. Use a single exercise per turn to keep multi-question handling unchanged. Give a learner-requested exercise a suitable plan node before assigning it.
2. **Wait.** Integrate the tool with `src/core/pending.ts`, question parsing and `src/core/question-calls.ts`. Reuse the question stopper and background wake guard. Only make a validated assignment downloadable. Show generation progress and a retry action on failure. An interrupted generation cannot create an answerable but missing project.
3. **Collect.** Render an inline lesson card through `components/question-dock.tsx`. Show the goal, download, requested paths, selected files and submission control. Map individual files to the requested paths and ask for clarification on ambiguous names. For ZIPs, allow one enclosing project folder. Inspect entries with bounded decompression before accepting any. Preview exactly which files will be sent and exclude unrelated files such as credentials and installed dependencies.
4. **Review.** Associate each accepted attempt with the open exercise. Keep the question pending during review. A model failure allows retry of the same submission. A review requesting changes displays feedback and reopens submission without consuming the pending question. Keep prior reviews accessible. Only the final successful review resolves the question through the answer flow in `src/server/chat-handler.ts`. Keep a way to ask for help during revision.
5. **Advance.** Update both position calculations in `src/core/contracts/plan.ts` to recognize the tool. Derive a pass in `src/core/coverage.ts` only from a server-verified successful review for the matching attempt, lesson and node. Existing `pass_step` validates answered explanations specifically. Keep that check intact. Resume teaching once and expose only the public learning outcome to graph extraction. Repeated submissions must not duplicate progress.

### Review policy

Compare behavior and design against stated requirements. Treat the reference as an example and accept other correct algorithms. Cite files and lines where possible. Explain why each required change matters and suggest a focused next step. Give separate feedback on naming, readability, idioms, error handling, tests and efficiency where relevant. Style preferences alone do not block progress unless explicitly required. Avoid revealing the full solution during revisions.

For the search example, a reviewer might flag that `low = mid` leaves the interval unchanged when two elements remain. Ask the learner to trace that input. Separately suggest using a descriptive variable name. Identify which claims follow from reading the code and which rely on reported output. If evidence is insufficient, ask for the missing evidence.

## Implementation and acceptance checks

| Phase | Deliverable | Check before moving on |
| --- | --- | --- |
| 0 | Design, contracts, evaluation workflow and test plan | Review this document before changing runtime behavior. |
| 1 | Core types, validation, lesson storage and ZIP generation | Round-trip a fixture, verify file paths and contents, exclude solution markers, test cross-lesson isolation and cleanup. |
| 2 | Structured writer and private reference generation | Generate samples in two languages. Manually verify instructions, TODOs, setup and reference behavior in a disposable environment. Reject incomplete output. |
| 3 | Teacher tool and pending lesson state | Check proactive and requested assignments, plan gating, failed generation, refresh, interruption and background wakes. |
| 4 | Download and submission widget | Verify individual uploads and nested project ZIPs yield the same accepted files. Reject unsafe or oversized submissions and preserve work on errors. |
| 5 | Source review and revision loop | Try correct, alternative, incomplete and misleading submissions. Test model failure, duplicate submit, privacy and resubmission. |
| 6 | Progress, graph integration and end-to-end testing | Verify one pass after revision, persistence across restart, deletion, unchanged quiz and explain behavior, typecheck, lint and tests. |
