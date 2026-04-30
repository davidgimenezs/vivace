"""Language adapters: parse source code into semantic representations.

Phase 2+ work. Each adapter wraps tree-sitter (and, for Python, stdlib ast)
to produce Variable / Function / Scope / Pointer objects from source code.
"""
