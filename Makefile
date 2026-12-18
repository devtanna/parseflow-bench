# ParseFlow Bench: local document-parsing benchmark. `make` lists the targets.

PORT    ?= 3000
VERSION ?= v0.1
GEN     ?= ../document_generator
PY      := $(GEN)/.venv/bin/python
POOLS   := $(GEN)/out/smoke $(GEN)/out/dev $(GEN)/out/germany \
           $(GEN)/out/bench_pool_en $(GEN)/out/bench_pool_de $(GEN)/out/bench_pool_mixed
FAMILIES := quote delivery_note payslip utility_bill tenancy hr_letter insurance medical travel vehicle education online_invoice

.DEFAULT_GOAL := help
.PHONY: help install dev start build typecheck models pull pool dataset reset-db

help: ## Show targets
	@awk 'BEGIN{FS=":.*?## "} /^[a-z-]+:.*?## /{printf "  \033[36m%-10s\033[0m %s\n",$$1,$$2}' $(MAKEFILE_LIST)

install: ## Install JS dependencies
	pnpm install

dev: ## Run the app at http://localhost:$(PORT) (needs Ollama running)
	pnpm dev --port $(PORT)

build: ## Production build
	pnpm build

start: build ## Production server
	pnpm start --port $(PORT)

typecheck: ## Type-check
	pnpm typecheck

models: ## Starter models and whether Ollama has them
	@ollama list 2>/dev/null >/tmp/.pfb_ollama || { echo "Ollama is not running (ollama serve)"; exit 1; }
	@grep -oE 'id: "[^"]+"' src/lib/models.ts | cut -d'"' -f2 | while read m; do \
	  if grep -q "^$$m " /tmp/.pfb_ollama || grep -q "^$$m:latest " /tmp/.pfb_ollama; then echo "  ✓ $$m"; else echo "  · $$m   (make pull MODEL=$$m)"; fi; done

pull: ## Download a model: make pull MODEL=gemma4:e4b
	@test -n "$(MODEL)" || (echo "set MODEL=<ollama tag>"; exit 1)
	ollama pull $(MODEL)

pool: ## Generate extra candidate documents (12 richer families x de/en/mixed) with Parseflow Synth
	cd $(GEN) && for l in en de mixed; do \
	  uv run parseflow-synth generate -o out/bench_pool_$$l --language $$l --count 360 --seed 20261216 --workers 8 \
	    $(foreach f,$(FAMILIES),-f $(f)); done

dataset: ## Rebuild public/bench/$(VERSION) from the generator output (bump VERSION for a new set)
	$(PY) scripts/build_dataset.py --version $(VERSION) $(POOLS)

reset-db: ## Delete all stored results (data/bench.sqlite)
	@printf "Delete data/bench.sqlite? [y/N] " && read a && [ "$$a" = y ] && rm -f data/bench.sqlite* && echo deleted || echo kept
