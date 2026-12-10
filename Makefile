.PHONY: install data dev api web test test-backend test-frontend e2e build

install:            ## Python + Node dependencies
	python3 -m pip install -e ".[dev]"
	cd frontend && npm install

data:               ## raw → processed → validated (+ docs/VALIDATION_REPORT.md)
	python3 scripts/build_data.py

api:                ## FastAPI on :8000 (OpenAPI docs at /docs)
	cd backend && python3 -m uvicorn atlas.api.main:app --reload --port 8000

web:                ## Vite dev server on :5173 (proxies /api to :8000)
	cd frontend && npm run dev

test: test-backend test-frontend

test-backend:
	cd backend && python3 -m pytest --cov=atlas

test-frontend:
	cd frontend && npx tsc -b && npx vitest run

e2e:                ## requires `make api` running; uses Playwright
	cd frontend && npx vite build && npx playwright test

build:              ## production bundle served by FastAPI at http://localhost:8000
	cd frontend && npx vite build
