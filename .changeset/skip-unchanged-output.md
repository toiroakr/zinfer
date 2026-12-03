---
"vinfer": minor
"zinfer-mini": minor
"zinfer": minor
---

feat: a generated file whose content equals the file already on disk is no longer rewritten, so its mtime stays put (the log line reads `Unchanged:` instead of `Generated:`). A new `format` config option, `(content, filePath) => string | Promise<string>`, formats each generated file before that comparison, so a project's formatter no longer has to run afterwards and rewrite every file.
