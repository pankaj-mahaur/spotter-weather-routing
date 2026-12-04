.PHONY: dev-backend dev-frontend test

dev-backend:
	cd backend && uv run --locked python manage.py runserver 127.0.0.1:8000

dev-frontend:
	npm --prefix frontend run dev

test:
	cd backend && uv run --locked pytest
	npm --prefix frontend run typecheck
