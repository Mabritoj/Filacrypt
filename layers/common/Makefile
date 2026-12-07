# Builds CommonLayer for `sam build` (BuildMethod: makefile).
#
# Every package lives at src/<tier>/<package>/ (tier = domain, data or shared)
# and is published as nodejs/node_modules/<package>/, so handlers import it by
# its bare name (e.g. `from 'member-service'`) whatever tier folder it is in.
#
# Each package is bundled on its own with every other layer package marked
# external, so no package carries a copy of another. A new package needs no
# change here: give it an index.ts and a package.json under a tier folder.

PACKAGE_ENTRIES := $(sort $(wildcard src/*/*/index.ts))
LAYER_PACKAGES := $(notdir $(patsubst %/index.ts,%,$(PACKAGE_ENTRIES)))
EXTERNALS := $(foreach package,$(LAYER_PACKAGES),--external:$(package))

# Gives the ESM output `require`/`__filename`/`__dirname`, which bundled
# CommonJS dependencies (the AWS SDK, aws-jwt-verify, the Bedrock SDK) expect.
# Harmless for packages that don't need it.
BANNER := --banner:js='import { createRequire } from "module"; import { fileURLToPath } from "url"; import { dirname } from "path"; const require = createRequire(import.meta.url); const __filename = fileURLToPath(import.meta.url); const __dirname = dirname(__filename);'

build-CommonLayer:
	set -e; \
	for entry in $(PACKAGE_ENTRIES); do \
	  dir=$$(dirname "$$entry"); \
	  name=$$(basename "$$dir"); \
	  out="$(ARTIFACTS_DIR)/nodejs/node_modules/$$name"; \
	  if [ -e "$$out" ]; then echo "Duplicate layer package name: $$name" >&2; exit 1; fi; \
	  mkdir -p "$$out"; \
	  npx esbuild "$$entry" --bundle --platform=node --format=esm $(EXTERNALS) $(BANNER) --outfile="$$out/index.js"; \
	  cp "$$dir/package.json" "$$out/package.json"; \
	done
