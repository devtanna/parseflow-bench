# ParseFlow Bench: local document-parsing benchmark. `make` lists the targets.

PORT    ?= 3000

.DEFAULT_GOAL := help
.PHONY: help install dev start build typecheck models pull reset-db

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

reset-db: ## Delete all stored results (data/bench.sqlite)
	@printf "Delete data/bench.sqlite? [y/N] " && read a && [ "$$a" = y ] && rm -f data/bench.sqlite* && echo deleted || echo kept
