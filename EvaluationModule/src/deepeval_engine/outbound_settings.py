"""The setting that safe_outbound_url reads, from the environment."""

import os


class _Settings:
    @property
    def outbound_block_private_networks(self) -> bool:
        """OUTBOUND_BLOCK_PRIVATE_NETWORKS: only "true" turns it on, as in the
        backend and the AI Gateway."""
        return os.getenv("OUTBOUND_BLOCK_PRIVATE_NETWORKS") == "true"


settings = _Settings()
