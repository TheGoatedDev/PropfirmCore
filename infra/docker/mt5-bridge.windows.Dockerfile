# escape=`
# The MT5 bridge on Windows: MetaQuotes' Manager API (MT5Manager) ships for
# Windows only. Build on a Windows Server 2022 host from the repo root:
#   docker build -f infra/docker/mt5-bridge.windows.Dockerfile -t mt5-bridge .
FROM python:3.14-windowsservercore-ltsc2022
SHELL ["powershell", "-NoProfile", "-Command", "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue';"]

# unverified: MT5APIManager64.dll needs the MSVC runtime beyond what Python ships.
RUN Invoke-WebRequest https://aka.ms/vs/17/release/vc_redist.x64.exe -OutFile vc_redist.exe; `
    Start-Process vc_redist.exe -ArgumentList '/install', '/quiet', '/norestart' -Wait; `
    Remove-Item vc_redist.exe

RUN pip install --no-cache-dir uv==0.11.16

WORKDIR C:\app
ENV UV_PYTHON_DOWNLOADS=never `
    UV_LINK_MODE=copy `
    UV_COMPILE_BYTECODE=1
COPY pyproject.toml uv.lock .python-version ./
COPY packages/contracts/gen/python packages/contracts/gen/python
COPY apps/mt5-bridge-py apps/mt5-bridge-py
RUN uv sync --locked --no-dev --package mt5-bridge

# service.version groups events by deploy (o11y-standards).
ARG GIT_SHA=unknown
ENV OTEL_RESOURCE_ATTRIBUTES=service.version=${GIT_SHA} `
    MT5_CLIENT=manager `
    PORT=4100
EXPOSE 4100
# MT5Manager writes its logs to the working directory.
WORKDIR C:\app\data
ENTRYPOINT ["C:\\app\\.venv\\Scripts\\mt5-bridge.exe"]
