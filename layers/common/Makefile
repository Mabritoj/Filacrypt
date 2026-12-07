build-CommonLayer:
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/logger"
	npx esbuild src/logger/index.ts --bundle --platform=node --format=esm \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/logger/index.js"
	cp src/logger/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/logger/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/env-config"
	npx esbuild src/config/index.ts --bundle --platform=node --format=esm \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/env-config/index.js"
	cp src/config/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/env-config/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/workspace-auth"
	npx esbuild src/workspace-auth/index.ts --bundle --platform=node --format=esm \
	  --external:env-config \
	  --banner:js='import { createRequire } from "module"; import { fileURLToPath } from "url"; import { dirname } from "path"; const require = createRequire(import.meta.url); const __filename = fileURLToPath(import.meta.url); const __dirname = dirname(__filename);' \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/workspace-auth/index.js"
	cp src/workspace-auth/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/workspace-auth/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/dynamo-utils"
	npx esbuild src/dynamo-utils/index.ts --bundle --platform=node --format=esm \
	  --banner:js='import { createRequire } from "module"; import { fileURLToPath } from "url"; import { dirname } from "path"; const require = createRequire(import.meta.url); const __filename = fileURLToPath(import.meta.url); const __dirname = dirname(__filename);' \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/dynamo-utils/index.js"
	cp src/dynamo-utils/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/dynamo-utils/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/http-responses"
	npx esbuild src/http-responses/index.ts --bundle --platform=node --format=esm \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/http-responses/index.js"
	cp src/http-responses/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/http-responses/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/event-utils"
	npx esbuild src/event-utils/index.ts --bundle --platform=node --format=esm \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/event-utils/index.js"
	cp src/event-utils/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/event-utils/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/domain-errors"
	npx esbuild src/domain-errors/index.ts --bundle --platform=node --format=esm \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/domain-errors/index.js"
	cp src/domain-errors/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/domain-errors/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/data-layer"
	npx esbuild src/data-layer/index.ts --bundle --platform=node --format=esm \
	  --external:env-config \
	  --external:dynamo-utils \
	  --banner:js='import { createRequire } from "module"; import { fileURLToPath } from "url"; import { dirname } from "path"; const require = createRequire(import.meta.url); const __filename = fileURLToPath(import.meta.url); const __dirname = dirname(__filename);' \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/data-layer/index.js"
	cp src/data-layer/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/data-layer/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/workspace-service"
	npx esbuild src/workspace-service/index.ts --bundle --platform=node --format=esm \
	  --external:data-layer \
	  --external:domain-errors \
	  --external:dynamo-utils \
	  --external:logger \
	  --external:env-config \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/workspace-service/index.js"
	cp src/workspace-service/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/workspace-service/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/spool-service"
	npx esbuild src/spool-service/index.ts --bundle --platform=node --format=esm \
	  --external:data-layer \
	  --external:domain-errors \
	  --external:dynamo-utils \
	  --external:logger \
	  --external:env-config \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/spool-service/index.js"
	cp src/spool-service/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/spool-service/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/member-service"
	npx esbuild src/member-service/index.ts --bundle --platform=node --format=esm \
	  --external:data-layer \
	  --external:domain-errors \
	  --external:dynamo-utils \
	  --external:logger \
	  --external:env-config \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/member-service/index.js"
	cp src/member-service/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/member-service/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/usage-service"
	npx esbuild src/usage-service/index.ts --bundle --platform=node --format=esm \
	  --external:data-layer \
	  --external:domain-errors \
	  --external:dynamo-utils \
	  --external:logger \
	  --external:env-config \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/usage-service/index.js"
	cp src/usage-service/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/usage-service/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/user-directory"
	npx esbuild src/user-directory/index.ts --bundle --platform=node --format=esm \
	  --external:env-config \
	  --banner:js='import { createRequire } from "module"; import { fileURLToPath } from "url"; import { dirname } from "path"; const require = createRequire(import.meta.url); const __filename = fileURLToPath(import.meta.url); const __dirname = dirname(__filename);' \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/user-directory/index.js"
	cp src/user-directory/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/user-directory/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/user-service"
	npx esbuild src/user-service/index.ts --bundle --platform=node --format=esm \
	  --external:data-layer \
	  --external:domain-errors \
	  --external:dynamo-utils \
	  --external:logger \
	  --external:env-config \
	  --external:user-directory \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/user-service/index.js"
	cp src/user-service/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/user-service/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/account-service"
	npx esbuild src/account-service/index.ts --bundle --platform=node --format=esm \
	  --external:data-layer \
	  --external:domain-errors \
	  --external:dynamo-utils \
	  --external:logger \
	  --external:env-config \
	  --external:member-service \
	  --external:workspace-service \
	  --external:usage-service \
	  --external:user-service \
	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/account-service/index.js"
	cp src/account-service/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/account-service/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/assistant-model"
	npx esbuild src/assistant-model/index.ts --bundle --platform=node --format=esm 	  --external:env-config 	  --banner:js='import { createRequire } from "module"; import { fileURLToPath } from "url"; import { dirname } from "path"; const require = createRequire(import.meta.url); const __filename = fileURLToPath(import.meta.url); const __dirname = dirname(__filename);' 	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/assistant-model/index.js"
	cp src/assistant-model/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/assistant-model/package.json"
	mkdir -p "$(ARTIFACTS_DIR)/nodejs/node_modules/assistant-service"
	npx esbuild src/assistant-service/index.ts --bundle --platform=node --format=esm 	  --external:assistant-model 	  --outfile="$(ARTIFACTS_DIR)/nodejs/node_modules/assistant-service/index.js"
	cp src/assistant-service/package.json "$(ARTIFACTS_DIR)/nodejs/node_modules/assistant-service/package.json"
