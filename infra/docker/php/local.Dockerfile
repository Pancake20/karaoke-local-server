# Local Karaoke Server — PHP-FPM runtime (built from repo root context)
FROM composer:2 AS vendor

WORKDIR /app
COPY local-server/composer.json local-server/composer.lock ./
RUN composer install --no-dev --no-interaction --prefer-dist --no-scripts --no-autoloader --ignore-platform-req=ext-*
COPY local-server/ .
RUN composer dump-autoload --optimize --no-dev --no-scripts --ignore-platform-req=ext-*

FROM php:8.5-fpm-bookworm

ARG YTDLP_VERSION=2026.12.12

RUN apt-get update \
    && apt-get install -y --no-install-recommends libpq-dev libicu-dev libzip-dev ffmpeg python3 ca-certificates curl \
    && docker-php-ext-install -j"$(nproc)" pdo_pgsql pgsql bcmath intl pcntl zip \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL --retry 3 --retry-delay 2 \
        -o /usr/local/bin/yt-dlp \
        "https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/yt-dlp" \
    && chmod 0755 /usr/local/bin/yt-dlp \
    && yt-dlp --version

WORKDIR /var/www/html

COPY --from=vendor /app /var/www/html

RUN mkdir -p storage/framework/cache storage/framework/sessions storage/framework/views storage/logs storage/app/youtube-cache bootstrap/cache \
    && chown -R www-data:www-data storage bootstrap/cache

EXPOSE 9000

CMD ["php-fpm"]
