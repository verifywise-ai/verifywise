#!/bin/bash

# verify_checksum() {
#     local file=$1
#     local expected_checksum=$2
    
#     if command -v sha256sum &> /dev/null; then
#         echo "$expected_checksum  $file" | sha256sum -c -
#     elif command -v shasum &> /dev/null; then
#         echo "$expected_checksum  $file" | shasum -a 256 -c -
#     else
#         echo "Error: Neither sha256sum nor shasum found. Cannot verify checksums."
#         exit 1
#     fi
# }

# Function to detect whether to use `docker-compose` or `docker compose`
detect_docker_compose() {
    if command -v docker-compose &> /dev/null; then
        DOCKER_COMPOSE_CMD="docker-compose"
    elif docker compose version &> /dev/null; then
        DOCKER_COMPOSE_CMD="docker compose"
    else
        echo "Error: Neither 'docker-compose' nor 'docker compose' is available. Please install Docker Compose."
        exit 1
    fi
}

# Function to check and download Docker Compose files
check_and_download_compose_files() {
    if [ ! -f "docker-compose.yml" ]; then
        echo "docker-compose.yml not found. Downloading..."
        curl -fS --output docker-compose.yml https://raw.githubusercontent.com/verifywise-ai/verifywise/develop/docker-compose.yml
        if [ $? -ne 0 ]; then
            echo "Error: Failed to download docker-compose.yml. Please check your internet connection or the URL."
            exit 1
        fi
    fi
    # if [ ! -f "docker-compose.yml" ]; then
    #     echo "docker-compose.yml not found. Downloading..."
    #     curl -fSL --output docker-compose.yml https://raw.githubusercontent.com/verifywise-ai/verifywise/develop/docker-compose.yml
    #     if [ $? -ne 0 ]; then
    #         echo "Error: Failed to download docker-compose.yml."
    #         exit 1
    #     fi
        
    #     # Extract checksum for docker-compose.yml
    #     COMPOSE_CHECKSUM=$(grep "docker-compose.yml" checksums.sha256 | awk '{print $1}')
    #     echo "Verifying docker-compose.yml..."
    #     verify_checksum "docker-compose.yml" "$COMPOSE_CHECKSUM" || exit 1
    # fi

    if [ ! -f "docker-compose.prod.yml" ]; then
        echo "docker-compose.prod.yml not found. Downloading..."
        curl -fS --output docker-compose.prod.yml https://raw.githubusercontent.com/verifywise-ai/verifywise/develop/docker-compose.prod.yml
        if [ $? -ne 0 ]; then
            echo "Error: Failed to download docker-compose.prod.yml. Please check your internet connection or the URL."
            exit 1
        fi
    fi
    # if [ ! -f "docker-compose.prod.yml" ]; then
    #     echo "docker-compose.prod.yml not found. Downloading..."
    #     curl -fSL --output docker-compose.prod.yml https://raw.githubusercontent.com/verifywise-ai/verifywise/develop/docker-compose.prod.yml
    #     if [ $? -ne 0 ]; then
    #         echo "Error: Failed to download docker-compose.prod.yml."
    #         exit 1
    #     fi
        
    #     # Extract checksum for docker-compose.prod.yml
    #     PROD_CHECKSUM=$(grep "docker-compose.prod.yml" checksums.sha256 | awk '{print $1}')
    #     echo "Verifying docker-compose.prod.yml..."
    #     verify_checksum "docker-compose.prod.yml" "$PROD_CHECKSUM" || exit 1
    # fi
}

# Secrets that must be set (non-empty) before any container starts.
# Keep in sync with the `${VAR:?...}` guards in docker-compose.yml and the
# .env.prod example in shared/user-guide-content/content/getting-started/installing.ts.
# ENCRYPTION_KEY: the backend and worker images run with NODE_ENV=production and
# refuse to start without it (Servers/utils/encryption.utils.ts).
REQUIRED_SECRETS="DB_PASSWORD SUPERADMIN_PASSWORD JWT_SECRET REFRESH_TOKEN_SECRET ENCRYPTION_ALGORITHM ENCRYPTION_PASSWORD ENCRYPTION_KEY AI_GATEWAY_INTERNAL_KEY EVAL_SERVER_INTERNAL_KEY"
# Key the backend used when ENCRYPTION_KEY was unset (DEFAULT_DEVELOPMENT_ENCRYPTION_KEY).
LEGACY_DEFAULT_ENCRYPTION_KEY="default-key-change-this-in-production-32chars!!"

# Function to verify all required secrets are set before starting Docker
check_required_secrets() {
    ENV_FILE=$1
    if [ ! -f "$ENV_FILE" ]; then
        echo "Error: $ENV_FILE file not found"
        exit 1
    fi

    MISSING=""
    for KEY in $REQUIRED_SECRETS; do
        # Last assignment for KEY, stripped of inline comment, surrounding whitespace and quotes
        VALUE=$(grep -E "^[[:space:]]*${KEY}=" "$ENV_FILE" | tail -n1 \
            | sed -E "s/^[[:space:]]*${KEY}=//; s/[[:space:]]+#.*$//; s/^[[:space:]]+//; s/[[:space:]]+$//; s/^[\"']//; s/[\"']$//; s/^[[:space:]]+//; s/[[:space:]]+$//")
        if [ -z "$VALUE" ]; then
            MISSING="$MISSING $KEY"
        fi
    done

    if [ -n "$MISSING" ]; then
        echo "Error: the following required secrets are not set in $ENV_FILE:"
        for KEY in $MISSING; do
            echo "  - $KEY"
        done
        echo ""
        case " $MISSING " in
            *" ENCRYPTION_KEY "*)
                echo "ENCRYPTION_KEY: for a new install, generate one with: openssl rand -base64 32"
                echo "  If this install ran before without ENCRYPTION_KEY, its stored credentials were"
                echo "  encrypted with the old default key. To keep them readable, add this line exactly,"
                echo "  without quotes (quotes would become part of the key):"
                echo "    ENCRYPTION_KEY=$LEGACY_DEFAULT_ENCRYPTION_KEY"
                echo "  Before rotating ENCRYPTION_KEY later: if API_TOKEN_HASH_SECRET is unset, set it to"
                echo "  the current ENCRYPTION_KEY value first. API and MCP tokens are hashed with"
                echo "  ENCRYPTION_KEY when API_TOKEN_HASH_SECRET is unset, so rotating would break them all."
                echo "  Then rotate and save each credential again."
                echo ""
                ;;
        esac
        echo "Set them (see the comments in $ENV_FILE for how to generate each value) and re-run."
        echo "Aborting: no Docker services were started."
        exit 1
    fi

    # load_env exports values as written, so quotes around ENCRYPTION_KEY reach the
    # backend as part of the key. Warn only: an install that has always run with the
    # quotes encrypted its credentials with them, and removing them would break that.
    RAW_KEY=$(grep -E "^[[:space:]]*ENCRYPTION_KEY=" "$ENV_FILE" | tail -n1 \
        | sed -E "s/^[[:space:]]*ENCRYPTION_KEY=//; s/[[:space:]]+#.*$//; s/^[[:space:]]+//; s/[[:space:]]+$//")
    case "$RAW_KEY" in
        \"*\"|\'*\')
            echo "Warning: ENCRYPTION_KEY in $ENV_FILE is wrapped in quotes. install.sh passes the"
            echo "  quotes to the backend as part of the key. Keep them only if this install has"
            echo "  always run with them. Otherwise remove them, or stored credentials won't decrypt."
            ;;
    esac
}

# Function to read environment variables from .env file
load_env() {
    ENV_FILE=$1
    if [ -f $ENV_FILE ]; then
        export $(cat $ENV_FILE | grep -v '#' | awk '/=/ {print $1}')
    else
        echo "Error: $ENV_FILE file not found"
        exit 1
    fi
}

wait_for_postgres() {
    echo "Waiting for PostgreSQL to be ready..."
    # Get the PostgreSQL container ID
    PG_CONTAINER=$($DOCKER_COMPOSE_CMD ps | grep postgresdb | grep Up | awk '{print $1}')
    
    # Wait for PostgreSQL to be ready to accept connections
    if [ -z "$PG_CONTAINER" ]; then
        echo "Error: PostgreSQL container not found or not running. Please ensure the container name matches 'postgresdb' in your docker-compose.yml file."
        exit 1
    fi
 
    until docker exec $PG_CONTAINER pg_isready; do
        echo "PostgreSQL is unavailable - sleeping"
        sleep 1
    done
    
    echo "PostgreSQL is ready!"
}

# Main script
main() {
    detect_docker_compose

    ENVIRONMENT=${1:-prod}
    echo "Running in $ENVIRONMENT mode"

    # Check and download Docker Compose files if needed
    check_and_download_compose_files

    # Verify required secrets are set BEFORE starting any container
    if [ $ENVIRONMENT == "dev" ]; then
        check_required_secrets .env.dev
    else
        check_required_secrets .env.prod
    fi

    # The key of the restricted store of original prompts, for the gateway only
    RAW_PROMPTS_COMPOSE=""
    if [ -f ".env.gateway" ]; then
        if [ ! -f "docker-compose.raw-prompts.yml" ]; then
            echo "docker-compose.raw-prompts.yml not found. Downloading..."
            if ! curl -fS --output docker-compose.raw-prompts.yml https://raw.githubusercontent.com/verifywise-ai/verifywise/develop/docker-compose.raw-prompts.yml; then
                echo "Error: Failed to download docker-compose.raw-prompts.yml. Please check your internet connection or the URL."
                exit 1
            fi
        fi
        RAW_PROMPTS_COMPOSE="-f docker-compose.raw-prompts.yml"
    fi

    # Start Docker Compose
    echo "Starting Docker Compose..."
    if [ $ENVIRONMENT == "dev" ]; then
        load_env .env.dev
        $DOCKER_COMPOSE_CMD -f docker-compose.yml -f docker-compose.override.yml $RAW_PROMPTS_COMPOSE --env-file .env.dev up --build -d
    else
        load_env .env.prod
        $DOCKER_COMPOSE_CMD -f docker-compose.yml -f docker-compose.prod.yml $RAW_PROMPTS_COMPOSE --env-file .env.prod up -d
    fi

    # Keep containers running in foreground
    $DOCKER_COMPOSE_CMD logs -f
}

# Run main function
main $1
