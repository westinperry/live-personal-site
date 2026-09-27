FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY football ./football
COPY main.py .
RUN useradd --uid 10001 --create-home football
USER football
ENV FOOTBALL_ROOT=/var/lib/football PYTHONUNBUFFERED=1
EXPOSE 8000
CMD ["gunicorn", "football.api:create_app()", "--bind", "0.0.0.0:8000", "--workers", "1", "--threads", "4", "--timeout", "120", "--max-requests", "1000", "--max-requests-jitter", "100"]
