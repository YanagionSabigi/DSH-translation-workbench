# Initial bootstrap tag only. G0 resolves it to a RepoDigest and supplies that
# exact value through TEX_BASE_IMAGE before the accepted build.
ARG TEX_BASE_IMAGE=debian:bookworm-slim
FROM ${TEX_BASE_IMAGE}
ARG TEX_BASE_IMAGE

LABEL org.opencontainers.image.title="DSH workbench XeLaTeX worker scaffold"
LABEL org.opencontainers.image.description="One-shot renderer; plugin application is not implemented"

RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
       python3 \
       texlive-xetex \
       texlive-latex-recommended \
       texlive-lang-chinese \
       fonts-noto-cjk \
       fonts-texgyre \
    && mkdir -p /opt/renderer /input /output /work \
    && dpkg-query -W -f='${binary:Package}\t${Version}\n' > /opt/renderer/packages.tsv \
    && xelatex --version > /opt/renderer/xelatex-version.txt \
    && printf '%s\n' "$TEX_BASE_IMAGE" > /opt/renderer/base-image.txt \
    && cp /etc/os-release /opt/renderer/os-release.txt \
    && rm -rf /var/lib/apt/lists/*

COPY entrypoint.py /opt/renderer/entrypoint.py

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOME=/tmp/home \
    LANG=C.UTF-8

USER 10001:10001
WORKDIR /work
ENTRYPOINT ["python3", "/opt/renderer/entrypoint.py"]
CMD ["--tex", "smoke.tex", "--output-stem", "smoke", "--timeout-seconds", "120"]
