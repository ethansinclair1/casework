# Casework

[Open Casework](https://ethansinclair1.github.io/casework/)

Generate repeatable test inputs and local runners for a function in a public GitHub repository or UTF-8 file. The browser never imports the selected code. GitHub imports request a repository tree and up to three initial blobs to look for a supported function. Other files are fetched on selection. Anonymous GitHub limits apply.

## A reproducible bug

Load the example, select **add_item** and keep the basket argument omitted. Download the ZIP into a new empty folder. Extract it and run `python casework/runner.py`. C0002 fails because the previous call left a pear in the basket. Inspect `casework/failures.json`. Review the proposed change in **Fix review**. In this example, applying `git apply casework/candidate.patch` and rerunning the same suite removes the shared state. The suggestion only targets a narrow default-list pattern and changes how explicit None is treated. Never apply it blindly.

## Picking a mode

| Mode | What it checks |
| --- | --- |
| Mixed | Combines edge inputs with a deterministic generator. Add examples for exact result checks. |
| Unit | Runs only the JSON input and expected-output pairs you specify. |
| Boundary | Varies one parameter at a time. Chooses numeric limits and steps inward by 1 or 0.01. Tests short lengths for arrays and strings. The case count caps the set. |
| Regression | Use --record on reviewed working code, inspect the baseline and compare subsequent revisions. Existing defects can be recorded too. |
| Property | Select repeatability, idempotence, non-negative numeric output or preserved length. Choose a rule that actually applies to your function. |
| Performance | One warm-up per input followed by 3, 5, 9 or 15 timed calls. Inspect timings.json and repeat on a quiet machine before drawing conclusions. |
| Network | Send one GET or HEAD to an authorised HTTPS endpoint, or run a temporary loopback server locally. Check status, time, JSON media type, syntax and required fields. |

The local HTTP scenarios cover success, no content, missing resources, invalid JSON, timeout and transient failure followed by recovery. They demonstrate client behaviour against controlled fixtures. A browser request is subject to CORS and does not send cookies or follow redirects. Network exports contain the specified URL. Do not enter secrets.

## Limits and safety

Use side-effect-free, deterministic functions with JSON-compatible arguments and results. Python 3.10+ or Node 20+ is required. Only execute reviewed code in an appropriate isolated environment. The runners import the module, call it repeatedly and do not sandbox or forcibly interrupt it. They overwrite reports in the extracted casework directory. Keep reports and baselines private.

The scanner uses simple signature patterns for top-level Python functions and named JavaScript ES module exports. Up to ten positional arguments are supported. Complex annotations, methods, relative Python imports, multiline defaults and uncommon filenames may require a wrapper. Check type guesses. A finite input space can produce fewer than 1,000 distinct cases. Passing generated inputs without expected results cannot prove correctness.

## Development

Serve the root with `python -m http.server 8795 --bind 127.0.0.1`. Run `node test.mjs` with Node, Git and Python available. Tests extract real ZIPs, run the example before and after the proposed repair, record and replay baselines and detect a deliberately changed JavaScript implementation.

## Testing references

- [pytest parametrisation](https://docs.pytest.org/en/stable/how-to/parametrize.html)
- [ISTQB Foundation syllabus, boundary value analysis](https://istqb.org/wp-content/uploads/2024/11/ISTQB-CTFL_Syllabus_2018_v3.1.1.pdf)
- [Jest snapshot testing](https://jestjs.io/docs/snapshot-testing)
- [Hypothesis introduction](https://hypothesis.readthedocs.io/en/latest/tutorial/introduction.html)
- [Python timing guidance](https://docs.python.org/3/library/timeit.html)
- [MDN Fetch](https://developer.mozilla.org/en-US/docs/Web/API/Window/fetch)
- [Playwright API mocking](https://playwright.dev/python/docs/mock)
