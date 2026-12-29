FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 LANGGRAPH_STRICT_MSGPACK=true
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && pip check
COPY main.py .
COPY agent agent
COPY core core
COPY fetcher fetcher
COPY notifier notifier
COPY routes routes
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=45s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/ready',timeout=4)"
CMD ["uvicorn","main:app","--host","0.0.0.0","--port","8000","--limit-concurrency","100","--timeout-graceful-shutdown","45"]
