# FW Mem Guard Action

## Four KiB of RAM. One byte between green and red.

[See the verified Action 0.6.1 experiment](https://itainover-create.github.io/fw-mem-guard/github-action-memory-budget.html) and the [hosted checks](https://github.com/itainover-create/fw-mem-guard-action/actions/runs/51785386099). A passing test harness can include an expected budget failure. To see what that means in a code review, [open a blocked STM32 pull request](https://github.com/itainover-create/fw-mem-guard-pr-demo/pull/1), [read why it grew by 13,468 bytes](https://itainover-create.github.io/fw-mem-guard/newlib-nano-printf-float-flash.html) or [compare your own builds](https://itainover-create.github.io/fw-mem-guard/TRY_IT.html#your-builds). No board required.

Compare two final GNU ld MAP files with matching little-endian ARM ELF32 files. For each firmware build, CLI 0.6.0 budgets the occupied Flash and RAM extent, including alignment and placement gaps. The engine runs on a Linux x64 runner; the firmware target is ARM, not Linux x64. See [supported inputs](https://itainover-create.github.io/fw-mem-guard/SUPPORTED_INPUTS.html).

Generate a .fwmg.json project in FW Mem Guard, review its baseline hashes, regions and budgets, provision its baseline/current files, then run the check after linking. Pin the Action to the full commit behind its verified v0.6.1 release. The example pins the Action by commit; also review and pin your checkout step before using it in a controlled build. Action 0.6.1 runs Linux CLI 0.6.0. The Action and the CLI have separate version numbers.

```yaml
permissions:
  contents: read
jobs:
  memory-budget:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@v7
      # Build and provision the four firmware files referenced by firmware.fwmg.json here.
      - name: Check firmware budgets
        uses: itainover-create/fw-mem-guard-action@5cf5847ff3301d18d3d860bbf7074ac6a80483f5 # v0.6.1
        with:
          project: firmware.fwmg.json
          version: '0.6.0' # Linux CLI version
          report: fwmg-result.json
```

CLI asset: [fw-mem-guard-0.6.0-linux-x64.tar.gz](https://github.com/itainover-create/fw-mem-guard/releases/download/v0.6.0/fw-mem-guard-0.6.0-linux-x64.tar.gz), SHA-256 `446158f79173cfaa78f77691c5cee55bcf4bc145a5ff8908816ac4b8a382ca13`. The Action checks this pin before extraction. To avoid a CLI download, set `cli-archive` to a local copy of the original tar.gz: altered bytes fail without a network fallback. Provision the Action and other build tools separately. The wrapper uses its Node 24 runtime. Linux x64, glibc 2.28+, compatible libstdc++, tar and gzip are required.

| Outcome | CLI exit | Default Action result |
|---|---:|---|
| Within all limits | 0 | pass |
| Budget exceeded | 2 | failed check |
| Input, digest or execution error | 1 | failed check |

**Check failed? Find out what grew.** Open the baseline and the current `.map` file in the [browser map viewer](https://itainover-create.github.io/fw-mem-guard/linker-map-viewer.html). It lists the symbols and library objects behind the change and the reference that first pulled them in. The files stay on your computer.

`fail-on-budget-exceeded: 'false'` converts a budget violation to a warning; output `exit-code` stays 2. It does not suppress errors. A failed job is not proof of merge enforcement. Require the exact check on the target branch, review bypass settings and test the rule on both failing and passing pull requests before making that claim. Missing outputs are not success. The log and the job summary list every budget check in the CLI report, exceeded budgets first, with the actual value, the limit and the bytes over the limit. They show region names from your linker script, so anyone who can open the run can read them. The Action writes a new workspace-relative JSON report and refuses to overwrite it. The fields `baseline/current/delta` are allocated-section sums; use `extent_totals` and validated budget checks for budget decisions. Reports can identify private files/symbols: do not upload them by default. There is no automatic firmware upload or telemetry.

The wrapper license does not replace the binary CLI's [Version 1 license](https://itainover-create.github.io/fw-mem-guard/LICENSE.txt). In particular, this is not a blanket grant of free institution-wide teaching use. Older packages retain their own terms.
