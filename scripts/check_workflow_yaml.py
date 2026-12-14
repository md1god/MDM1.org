#!/usr/bin/env python3
"""Reject workflow YAML that GitHub would silently refuse to run.

GitHub rejects a workflow file with duplicate mapping keys (for example
`permissions:` listing `actions:` twice): the file becomes invalid and every run
ends with zero jobs, which looks like "nothing to do". PyYAML accepts duplicate
keys by default, so this check uses a strict loader and also requires a top-level
`jobs:` mapping.

Usage: python3 scripts/check_workflow_yaml.py [file ...]
"""
import glob
import sys

import yaml


class StrictLoader(yaml.SafeLoader):
    pass


def strict_mapping(loader, node, deep=False):
    seen = set()
    for key_node, _ in node.value:
        key = loader.construct_object(key_node, deep=deep)
        try:
            duplicate = key in seen
        except TypeError:  # unhashable key: let PyYAML report it normally
            duplicate = False
        if duplicate:
            raise yaml.constructor.ConstructorError(
                "while constructing a mapping", node.start_mark,
                "found duplicate key %r" % (key,), key_node.start_mark)
        seen.add(key)
    return yaml.SafeLoader.construct_mapping(loader, node, deep)


StrictLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, strict_mapping)


def check(path):
    with open(path, encoding="utf-8") as f:
        doc = yaml.load(f, Loader=StrictLoader)
    if not isinstance(doc, dict):
        raise ValueError("top level is not a mapping")
    jobs = doc.get("jobs")
    if not isinstance(jobs, dict) or not jobs:
        raise ValueError("no top-level jobs mapping")
    return len(jobs)


def main(paths):
    paths = paths or sorted(glob.glob(".github/workflows/*.yml") + glob.glob(".github/workflows/*.yaml"))
    bad = 0
    for path in paths:
        try:
            jobs = check(path)
        except Exception as e:  # noqa: BLE001 - every parse problem must fail the check
            bad += 1
            print("::error file=%s::%s" % (path, " ".join(str(e).split())[:300]))
        else:
            print("ok %s (%d jobs)" % (path, jobs))
    if bad:
        print("%d workflow file(s) invalid" % bad, file=sys.stderr)
        return 1
    print("All %d workflow files are valid YAML with unique keys." % len(paths))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
