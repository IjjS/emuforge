"""Shared helpers for the .pm/bin scripts. Not a command."""
import contextlib
import datetime as dt
import fcntl
import json
import os
import pathlib
import subprocess
import sys
import time

CHECKOUT = pathlib.Path(__file__).resolve().parents[2]
ROOT = CHECKOUT  # worktrees share the main checkout's local harness state
if (CHECKOUT / ".git").is_file():
    git_dir = subprocess.check_output(
        ["git", "-C", str(CHECKOUT), "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True,
    ).strip()
    ROOT = pathlib.Path(git_dir).parent
PROJECT = "emuforge"
PROJECT_CODE = "ef"
PROJECT_LABEL = f"pm.project={PROJECT}"
PM = ROOT / ".pm"
RUN = PM / "run"
REPORTS = RUN / "reports.jsonl"  # pm-report's file channel (pm-report, pm-watchd)
BIN = PM / "bin"
RUN.mkdir(parents=True, exist_ok=True)

PANE_ADMISSION = RUN / "pane-admission"  # lock shared by pane starts and closes
PANES_HISTORY = RUN / "panes-history.jsonl"  # every pane ever started (for pm-cost)
WORKTREES = RUN / "worktrees.json"    # list of worktree dicts
PORTS = RUN / "ports.json"            # {port: worktree path}
PMINFO = RUN / "pm.json"              # old cost mappings and the current PM address
EVENTS = RUN / "events.log"

MODEL_IDS = {"opus": "claude-opus-5-5", "fable": "claude-fable-5-2", "sonnet": "claude-sonnet-5-5", "haiku": "claude-haiku-5-5"}
# Worker panes share one limit across all sides. All roles count toward the total.
LIMITS = {"worker": 16, "total": 24, "mem_gb": 22.5}
SIDES = {"s": "studio", "e": "engine"}


def now():
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


def tool_path():
    """Keep the current PATH first and add Bun's install directory if it exists."""
    path = os.environ.get("PATH", os.defpath)
    install = os.path.expanduser(os.environ.get("BUN_INSTALL") or "~/.bun")
    bin_dir = str(pathlib.Path(install).absolute() / "bin")
    if bin_dir in path.split(os.pathsep) or not os.path.isdir(bin_dir):
        return path
    return f"{path}{os.pathsep}{bin_dir}" if path else bin_dir


def load(path, default):
    try:
        return json.loads(pathlib.Path(path).read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def save(path, obj):
    """Write obj as JSON through a temp file of this writer's own in the same folder, then move it over the file, so a
    reader sees the old file or the new one and two writers never share a temp file (issue 504). A file several
    processes change is changed with `update`, never with a load and a save of its own."""
    import tempfile
    path = pathlib.Path(path)
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w") as f:
            f.write(json.dumps(obj, ensure_ascii=False, indent=1))
        os.replace(tmp, path)
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(tmp)
        raise


@contextlib.contextmanager
def locked(path):
    """Hold the lock of a shared file: flock on `<file>.lock` beside it (the file itself cannot carry the lock, since
    save moves a new file over it). Blocks until the holder lets go."""
    path = pathlib.Path(path)
    with open(path.with_name(path.name + ".lock"), "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


@contextlib.contextmanager
def update(path, default):
    """One read-change-write of a shared file under its lock (issue 504): yields the loaded value (`default` when the
    file is missing or broken) to change in place, and saves it when the block ends without an exception. Whatever
    changed the file before the lock was taken is in the value, so writers at the same moment lose nothing. The block
    is short: no terminal call, no sleep, no subprocess."""
    with locked(path):
        obj = load(path, default)
        yield obj
        save(path, obj)


def log(line):
    with EVENTS.open("a") as f:
        f.write(f"{now()} {line}\n")


class HCError(RuntimeError):
    def __init__(self, args, kind, message):
        self.kind = kind
        super().__init__(f"hc {args[0]}: {message}")


def hc(*args, check=True, json_output=True, timeout=75):
    """Run a local terminal command with a bounded wait. Return None on an optional failure."""
    argv = ["hc", args[0], *(["--json"] if json_output else []), *args[1:]]
    try:
        p = subprocess.run(argv, capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as e:
        if check:
            raise HCError(args, "unavailable", str(e)) from e
        return None
    if p.returncode:
        if not check:
            return None
        message = (p.stderr or p.stdout).strip()
        try:
            error = json.loads(message)["error"]
        except (ValueError, KeyError, TypeError):
            error = {"message": message or f"exit {p.returncode}"}
        raise HCError(args, error.get("kind"), error.get("message", message))
    if not json_output:
        return p.stdout
    try:
        return json.loads(p.stdout)
    except ValueError as e:
        if check:
            raise HCError(args, "invalid_response", "expected JSON") from e
        return None


def terminal_name(name):
    return f"{PROJECT_CODE}-{name}"


def terminal_labels(entry):
    keys = ("issue", "role", "unit", "lead", "kind", "model", "effort", "side", "resets")
    return {"pm.project": PROJECT, "pm.root": str(ROOT),
            **{f"pm.{k}": str(entry[k]) for k in keys if entry.get(k) not in (None, "")}}


def label_args(labels):
    return [arg for k, v in labels.items() for arg in ("--label", f"{k}={v}")]


def terminal_entry(record, *, same_root=True):
    """A managed local terminal, addressed by hc's stable ID and the harness's short name."""
    labels = record.get("labels") or {}
    address, name = record.get("address"), record.get("name")
    prefix = terminal_name("")
    if (labels.get("pm.project") != PROJECT or (same_root and labels.get("pm.root") != str(ROOT))
            or not address or "/" in address or not name or not name.startswith(prefix)):
        return None
    entry = {k[3:]: v for k, v in labels.items() if k.startswith("pm.")}
    status = record.get("status") or {}
    if isinstance(status, str):
        status = {"state": status}
    entry.update(name=name[len(prefix):], address=address, cwd=record.get("cwd"), pid=record.get("pid"),
                 status=status.get("state"), blocked_kind=status.get("kind"), blocked_message=status.get("msg"),
                 status_ms=record.get("status_ms"), turn=record.get("turn", 0), parent=record.get("parent"),
                 gone=record.get("state") != "live")
    return entry


def terminals(*, finished=False, same_root=True, check=True):
    """Local project terminals. None distinguishes an optional failed listing from an empty registry."""
    opts = ["--all"] if finished else []
    entries = []
    try:
        result = hc("ls", "--label", PROJECT_LABEL, *opts)
        records = result.get("terminals") if isinstance(result, dict) else None
        if not isinstance(records, list):
            raise HCError(("ls",), "invalid_response", "expected a terminals list")
        # The list filters by label, but hc 0.1.23 only returns labels in the terminal detail.
        for index, record in enumerate(records, 1):
            address = record.get("address") if isinstance(record, dict) else None
            if not isinstance(address, str) or not address:
                raise HCError(("ls",), "invalid_response", f"terminal record {index} has no address")
            if "/" in address:
                continue
            try:
                detail = hc("get", address)
            except HCError as e:
                if e.kind == "not_found":
                    continue  # Removed after the list was read.
                raise
            labels = detail.get("labels") if isinstance(detail, dict) else None
            if not isinstance(labels, dict):
                raise HCError(("get",), "invalid_response", f"terminal {address} has no labels")
            if labels.get("pm.project") and labels["pm.project"] != PROJECT:
                continue
            if detail.get("address") != address:
                raise HCError(("get",), "invalid_response", f"terminal {address} has no matching address")
            missing = [key for key in ("pm.project", "pm.root", "pm.role") if not labels.get(key)]
            missing += [key for key in ("name", "cwd", "state") if not detail.get(key)]
            if missing:
                raise HCError(("get",), "invalid_response", f"terminal {address} is missing {', '.join(missing)}")
            if (finished or detail["state"] == "live") and (entry := terminal_entry(detail, same_root=same_root)):
                entries.append(entry)
    except HCError as e:
        if check:
            raise
        print(e, file=sys.stderr)
        return None
    return entries


def terminal_at(address):
    result = hc("get", address, check=False)
    return terminal_entry(result) if result is not None else None


def brief_path(entry):
    role, unit = entry["role"], entry.get("unit")
    folder = PM / f"issue-{entry['issue']}"
    if role == "worker":
        return folder / f"brief-{unit}.md"
    if role == "harness-engineer" and unit:
        part = folder / f"brief-{role}-{unit}.md"
        if part.is_file():
            return part
    return folder / f"brief-{role}.md"


def mem_gb():
    """Return (used_gb, swap_used_gb, swap_total_gb) like the PM rules define: active+wired+compressed, 16 KB pages."""
    try:
        vm = subprocess.run(["vm_stat"], capture_output=True, text=True).stdout
    except OSError:  # no vm_stat (Linux): nothing is known, and an unknown reading is room
        vm = ""
    vals = {}
    for line in vm.splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            vals[k.strip()] = int(v.strip().rstrip(".") or 0) if v.strip().rstrip(".").isdigit() else 0
    pages = vals.get("Pages active", 0) + vals.get("Pages wired down", 0) + vals.get("Pages occupied by compressor", 0)
    used = pages * 16384 / 1073741824
    try:
        sw = subprocess.run(["sysctl", "-n", "vm.swapusage"], capture_output=True, text=True).stdout
    except OSError:
        sw = ""
    import re
    m = re.search(r"total = ([0-9.]+)M\s+used = ([0-9.]+)M", sw)
    st, su = (float(m.group(1)) / 1024, float(m.group(2)) / 1024) if m else (0.0, 0.0)
    return used, su, st


def cpu_pct(seconds=1):
    """CPU in use across all cores over `seconds`, in percent (100 - idle), or None when top gave no answer.
    The first sample of top is since boot, so two are taken and the second is read."""
    import re
    try:
        out = subprocess.run(["top", "-l", "2", "-n", "0", "-s", str(seconds)], capture_output=True, text=True,
                             timeout=seconds + 10).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    idle = re.findall(r"CPU usage:.*?([0-9.]+)% idle", out)
    return round(100 - float(idle[-1]), 1) if idle else None


def thermal_state():
    """macOS Foundation's processInfo.thermalState, or None when unavailable."""
    if sys.platform != "darwin":
        return None
    import ctypes as c
    try:
        c.CDLL("/System/Library/Frameworks/Foundation.framework/Foundation")
        objc = c.CDLL("/usr/lib/libobjc.A.dylib")
        objc.objc_getClass.argtypes = objc.sel_registerName.argtypes = [c.c_char_p]
        objc.objc_getClass.restype = objc.sel_registerName.restype = c.c_void_p
        send_object = c.CFUNCTYPE(c.c_void_p, c.c_void_p, c.c_void_p)(("objc_msgSend", objc))
        send_integer = c.CFUNCTYPE(c.c_long, c.c_void_p, c.c_void_p)(("objc_msgSend", objc))
        info = send_object(objc.objc_getClass(b"NSProcessInfo"), objc.sel_registerName(b"processInfo"))
        value = send_integer(info, objc.sel_registerName(b"thermalState"))
        return {0: "nominal", 1: "fair", 2: "serious", 3: "critical"}.get(value)
    except (OSError, AttributeError):
        return None


def wake_watchd():
    """Tell a running pm-watchd to look now instead of at its next tick (SIGUSR1). Silent when none runs."""
    import signal
    try:
        # watchd.wake exists only while a daemon that handles the signal runs; an older one would die of it
        pid = int((RUN / "watchd.wake").read_text())
        cmd = subprocess.run(["ps", "-o", "command=", "-p", str(pid)], capture_output=True, text=True).stdout
        if "pm-watchd" in cmd:  # a stale file whose pid now belongs to something else is left alone
            os.kill(pid, signal.SIGUSR1)
    except (FileNotFoundError, ValueError, ProcessLookupError, PermissionError):
        pass


def _runs(pid, word):
    """True when pid is a live process whose command line holds `word`."""
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    cmd = subprocess.run(["ps", "-o", "command=", "-p", str(pid)], capture_output=True, text=True).stdout
    return word in cmd


def notify(title, text):
    """Show a local system notification when the PM cannot be reached."""
    if sys.platform == "darwin":
        script = 'on run argv\n display notification (item 2 of argv) with title (item 1 of argv)\nend run'
        subprocess.run(["osascript", "-e", script, title, text[:200]], capture_output=True)


def pane_rss_gb(pid):
    """Resident memory of a terminal's process and its descendants, in GB."""
    if not pid:
        return 0.0
    ps = subprocess.run(["ps", "-axo", "pid=,ppid=,rss="], capture_output=True, text=True).stdout
    children, rss = {}, {}
    for line in ps.splitlines():
        parts = line.split()
        if len(parts) != 3:
            continue
        pid, ppid, kb = int(parts[0]), int(parts[1]), int(parts[2])
        children.setdefault(ppid, []).append(pid)
        rss[pid] = kb
    total, stack, seen = 0, [pid], set()
    while stack:
        pid = stack.pop()
        if pid in seen:
            continue
        seen.add(pid)
        total += rss.get(pid, 0)
        stack.extend(children.get(pid, []))
    return total / 1048576


def issue_dir(n):
    d = PM / f"issue-{n}"
    d.mkdir(parents=True, exist_ok=True)
    return d


def side_of(unit):
    """The unit's Studio, engine or other side."""
    return SIDES.get((unit or "")[:1], "other")


# A plan acts on its own issue. The owner can run the scripts from outside hc.
WAITING = RUN / "waiting.json"
PLAN_OPENS = ("worker", "rev", "crit", "analyst")
PANE_ROLES = ("plan", *PLAN_OPENS, "harness-engineer")


def require_split_plan(issue):
    memo = load(PM / f"issue-{issue}" / "brief.json", {})
    if memo.get("plan_context") != "split":
        sys.exit(f"refused: issue #{issue} needs plan_context: split to use an analyst")


def caller_terminal():
    address = os.environ.get("HC_TERMINAL_ID")
    if not address:
        return None
    entry = terminal_at(address)
    if not entry or entry["gone"]:
        sys.exit(f"refused: {address} is not a live {PROJECT} harness terminal")
    return entry


def caller():
    """This terminal's harness role, or None for the PM or the owner's shell outside hc."""
    entry = caller_terminal()
    return entry if entry and entry["role"] != "pm" else None


def guard(what, issue=None, plan_may=False):
    """Refuse (exit 1, one line) when a pane runs what is the pm's. With plan_may, a plan may run it for its own issue.
    Returns the calling pane's entry, or None for the pm."""
    c = caller()
    if c is None:
        return None
    who = f"{c['name']} ({c.get('role')} of #{c.get('issue')})"
    if plan_may and c.get("role") == "plan":
        if issue is not None and str(issue) == str(c.get("issue")):
            return c
        sys.exit(f"refused: {who} acts only on its own issue #{c.get('issue')}; {what} names #{issue}")
    sys.exit(f"refused: {what} is the pm's" + ("; a plan may run it for its own issue" if plan_may else "")
             + f"; {who} may not")


def state_note(entry):
    """The role's state file, in its worktree or in the issue's folder."""
    role, issue = entry["role"], entry["issue"]
    if role in ("worker", "harness-engineer"):
        return pathlib.Path(entry["cwd"]) / "output" / "state.md"
    filename = "state.md" if role == "pm" else f"state-{role}.md"
    return PM / f"issue-{issue}" / filename


def memory_room(mem, limit=LIMITS["mem_gb"]):
    """Why memory or swap leaves no room, or None."""
    used, su, st = mem
    if used > limit:
        return f"memory {used:.1f}GB > {limit}GB"
    if st and st - su < 0.25:
        return f"swap free {(st - su) * 1024:.0f}MB < 256MB"
    return None


def thermal_room(state):
    if state in ("serious", "critical"):
        return f"thermal state {state}"
    return None


def machine_room(given=None):
    """Why heavy work must wait. Reuse the daemon's measurements when supplied."""
    mem = given["mem"] if given else mem_gb()
    why = memory_room(mem)
    if why:
        return why
    return thermal_room(given["thermal"] if given else thermal_state())


def room(role, issue, alive, tokens=True, given=None):
    """Why a new pane of this role may not start now, or None when there is room. The one judgement of the
    machine's limits that pm-pane (its QUEUE answer) and pm-watchd (EVENT room) share."""
    from _pmquota import start_allowed
    why = start_allowed(issue)
    if why:
        return why
    why = memory_room(given["mem"] if given else mem_gb())
    if why:
        return why
    if tokens:
        from _pmtokens import fmt, status as token_status
        rate, tgt, over = token_status()
        if over:
            return f"token rate {fmt(tgt, rate)} is over today's target {fmt(tgt, tgt['per_hour'])}"
    if len(alive) >= LIMITS["total"]:
        return f"{len(alive)} live panes >= {LIMITS['total']}"
    if role == "worker":
        n = sum(1 for r in alive if r.get("role") == "worker")
        cap = LIMITS["worker"]
        if n >= cap:
            return f"{n} worker panes >= {cap}"
    return None


def wait_for_room(asker, role, side, issue, reason):
    """Remember that a pane was told QUEUE; pm-watchd sends it `EVENT room <asker> pane <role> <side>` once there is room."""
    with update(WAITING, []) as rows:
        rows[:] = [w for w in rows if not (w.get("asker") == asker and w.get("role") == role and w.get("side") == side)]
        rows.append(dict(asker=asker, role=role, side=side, issue=str(issue), reason=reason, at=now()))


# --- asking for room to run a check (issue 478, part 2) ------------------------------------------------------------
# A pm-check that calls for a heavy module asks for room before its first step: it starts when check_room finds the
# machine under its limits, however many checks already run, and is otherwise answered WAIT with an expected wait.
CHECKS = RUN / "checks"                      # <pid>.json of each heavy pm-check that runs now; .start.lock
DURATIONS = RUN / "check-durations.jsonl"    # one line per step that ran: {at, step, seconds, status}
UNKNOWN_STEP = 300   # seconds counted for a step with no recorded duration
STEP_FLOOR = 30      # seconds: the least a running step is counted as still needing
IDLE_WAIT = 60       # seconds of wait when no check runs (the load is the machine's other work)
RECENT = 20          # recorded durations a step's estimate is the median of


def _is_pm_check(pid):
    return _runs(pid, "pm-check")


def running_checks():
    """The heavy pm-check runs recorded in CHECKS whose process is still a live pm-check; a file of a dead one is
    removed. Each: {pid, checkout, started (epoch s), steps, step, step_started}."""
    out = []
    for f in sorted(CHECKS.glob("*.json")) if CHECKS.exists() else ():
        r = load(f, None)
        pid = r.get("pid") if isinstance(r, dict) else None
        if not isinstance(pid, int) or not _is_pm_check(pid):
            f.unlink(missing_ok=True)
            continue
        out.append(r)
    return out


def note_check(entry):
    """Write (or rewrite) this run's entry in CHECKS."""
    CHECKS.mkdir(parents=True, exist_ok=True)
    save(CHECKS / f"{entry['pid']}.json", entry)


def end_check(pid):
    """This run has ended: its entry goes, and pm-watchd is woken, since a check that ends frees room (issue 497)."""
    (CHECKS / f"{pid}.json").unlink(missing_ok=True)
    wake_watchd()


def record_duration(step, seconds, status):
    with DURATIONS.open("a") as f:
        f.write(json.dumps(dict(at=now(), step=step, seconds=seconds, status=status)) + "\n")


def step_estimates():
    """{step: seconds}, the median of each step's last RECENT recorded durations."""
    seen = {}
    try:
        text = DURATIONS.read_text()
    except OSError:
        return {}
    for ln in text.splitlines():
        try:
            d = json.loads(ln)
            if isinstance(d.get("step"), str) and isinstance(d.get("seconds"), (int, float)):
                seen.setdefault(d["step"], []).append(float(d["seconds"]))
        except (ValueError, AttributeError):
            continue
    est = {}
    for step, xs in seen.items():
        xs = sorted(xs[-RECENT:])
        n = len(xs)
        est[step] = xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2
    return est


def remaining(entry, est, at):
    """Seconds a running check still needs: the rest of its current step (at least STEP_FLOOR), then its later steps."""
    steps = entry.get("steps") or []
    cur = entry.get("step")
    i = steps.index(cur) if cur in steps else 0
    later = steps[i + 1:] if cur in steps else steps[1:]
    first = steps[i] if steps else None
    left = 0.0
    if first is not None:
        elapsed = at - float(entry.get("step_started") or entry.get("started") or at)
        left = max(STEP_FLOOR, est.get(first, UNKNOWN_STEP) - elapsed)
    return left + sum(est.get(s, UNKNOWN_STEP) for s in later)


def check_room(running=None, at=None, given=None):
    """(why, wait seconds, [(checkout, step, seconds left)]) for a heavy check that asks now; why is None when there
    is room. The wait is the least any running check still needs (remaining), or IDLE_WAIT when none runs."""
    running = running_checks() if running is None else running
    why = machine_room(given)
    at = time.time() if at is None else at
    est = step_estimates()
    left = [(r.get("checkout"), r.get("step"), round(remaining(r, est, at))) for r in running]
    if why is None:
        return None, 0, left
    wait = min((s for _, _, s in left), default=IDLE_WAIT)
    return why, max(STEP_FLOOR, wait), left


def wait_for_check_room(asker, checkout, issue, reason, expected):
    """Remember that a pane was answered WAIT; pm-watchd sends it `EVENT room <asker> check <checkout>` once there is
    room. One row per asker and checkout; an asker answered WAIT again keeps its place and its first `at`, so the
    longest waiting is told first."""
    with update(WAITING, []) as rows:
        row = next((w for w in rows if w.get("asker") == asker and w.get("check") == checkout), None)
        if row is None:
            rows.append(dict(asker=asker, check=checkout, issue=str(issue), reason=reason, at=now(), expected=expected))
        else:
            row.update(reason=reason, expected=expected)
