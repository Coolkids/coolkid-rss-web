"""Compare the push endpoints and prepare GitHub Release notes."""
import os
import re
import subprocess
from pathlib import Path
import json


def version(content):
    return json.loads(content)["version"]


def git(*args):
    return subprocess.check_output(["git", *args], text=True).strip()


def main():
    before = os.environ["BEFORE"]
    sha = os.environ["GITHUB_SHA"]
    current = version(git("show", f"{sha}:package.json"))
    if before != "0" * 40 and current == version(git("show", f"{before}:package.json")):
        print("Project version unchanged. Skipping release.")
        return

    tag = "v" + current
    if not re.fullmatch(r"v[0-9][0-9A-Za-z.+_-]*", tag):
        raise ValueError(f"Invalid release tag: {tag!r}")
    if git("tag", "--list", tag):
        if git("rev-list", "-1", tag) != sha:
            raise ValueError(f"{tag} already points to another commit")
    previous = git("describe", "--tags", "--abbrev=0", "--match", "v[0-9]*",
                   "--exclude", tag, "--always", sha)
    base = f"{os.environ['GITHUB_SERVER_URL']}/{os.environ['GITHUB_REPOSITORY']}"
    if previous.startswith("v"):
        revision = f"{previous}..{sha}"
        link = f"{base}/compare/{previous}...{tag}"
    else:
        revision = sha
        link = f"{base}/commits/{tag}"
    notes = ["## 更新日志", ""]
    for line in git("log", "--format=%H %s", revision).splitlines():
        commit, _, title = line.partition(" ")
        title = re.sub(r"([\\`*_\[\]<>~])", r"\\\1", title)
        notes.append(f"- {title} ([`{commit[:8]}`]({base}/commit/{commit}))")
    notes.extend(["", f"[完整更新日志]({link})", ""])
    Path("release-notes.md").write_text("\n".join(notes), encoding="utf-8")
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        print(f"tag={tag}", file=output)


if __name__ == "__main__":
    main()
