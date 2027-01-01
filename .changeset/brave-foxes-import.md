---
"zinfer-mini": patch
---

Detect schemas in files that import the zod/mini namespace with `import { z } from "zod/mini"` (or an alias such as `import { z as zm }`), which were previously reported as having no zod/mini schemas.
