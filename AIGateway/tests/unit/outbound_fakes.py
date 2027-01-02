"""Local servers and a fake resolver for the outbound network tests.

Nothing here needs the internet. A public address (from ``PUBLIC``) is reached
by sending connections for it to a local server, at the point where the
connection is opened; every check runs before that on the address itself.
"""

import asyncio
import datetime
import json
import socket
import ssl
from typing import Callable

import aiohttp

PUBLIC = "93.184.216.34"
PUBLIC_V6 = "2606:2800:220:1:248:1893:25c8:1946"


class LocalServer:
    """A small HTTP/1.1 server on 127.0.0.1 that records its requests.

    tls: a server context, for https. keep_alive: serve more than one request on a
    connection. heads holds the head of each request, with its headers.
    """

    def __init__(
        self, answer: Callable[[str, str, bytes], tuple[int, dict, bytes]] | None = None,
        tls: ssl.SSLContext | None = None, keep_alive: bool = False,
    ):
        self._tls = tls
        self._keep_alive = keep_alive
        self.heads: list[str] = []
        self._answer = answer or (lambda *_: (200, {"Content-Type": "application/json"}, b"{}"))
        self.requests: list[tuple[str, str]] = []
        self.connections = 0
        self.port = 0

    async def __aenter__(self):
        self._server = await asyncio.start_server(self._serve, "127.0.0.1", 0, ssl=self._tls)
        self.port = self._server.sockets[0].getsockname()[1]
        return self

    async def __aexit__(self, *_):
        self._server.close()

    async def _serve(self, reader, writer):
        self.connections += 1
        try:
            while await self._serve_one(reader, writer) and self._keep_alive:
                pass
        except (asyncio.IncompleteReadError, ConnectionError, ssl.SSLError):
            pass
        finally:
            writer.close()

    async def _serve_one(self, reader, writer) -> bool:
        head = (await reader.readuntil(b"\r\n\r\n")).decode("latin-1")
        method, path, _ = head.split("\r\n", 1)[0].split(" ", 2)
        length = 0
        for line in head.split("\r\n")[1:]:
            if line.lower().startswith("content-length:"):
                length = int(line.split(":", 1)[1])
        body = await reader.readexactly(length) if length else b""
        self.requests.append((method, path))
        self.heads.append(head)
        status, headers, content = self._answer(method, path, body)
        lines = [f"HTTP/1.1 {status} X", f"Content-Length: {len(content)}"]
        lines += [] if self._keep_alive else ["Connection: close"]
        lines += [f"{name}: {value}" for name, value in headers.items()]
        writer.write(("\r\n".join(lines) + "\r\n\r\n").encode() + content)
        await writer.drain()
        return True


def certificate(folder, *names: str) -> tuple[ssl.SSLContext, str]:
    """A server context for these names and the file of its CA, for SSL_CERT_FILE."""
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    key = ec.generate_private_key(ec.SECP384R1())
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "test")])
    now = datetime.datetime.now(datetime.timezone.utc)
    signed = (
        x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
        .serial_number(1).not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName(n) for n in names]), critical=False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    cert_file, key_file = folder / "cert.pem", folder / "key.pem"
    cert_file.write_bytes(signed.public_bytes(serialization.Encoding.PEM))
    key_file.write_bytes(key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption(),
    ))
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(cert_file, key_file)
    return context, str(cert_file)


class FakeNetwork:
    """Names and public addresses for a test.

    ``names[host]`` is a list of answers, one per lookup (the last one repeats);
    an answer is a list of addresses, or an exception to raise. ``routes[address]``
    is the local port a connection to that address really opens.

    It stands in for the lookups and connections of utils.outbound_client and of
    aiohttp, which LiteLLM's own clients use. ``any_name`` answers every other name.
    """

    def __init__(self, monkeypatch):
        from utils import outbound_client

        self.names: dict[str, list] = {}
        self.routes: dict[str, int] = {}
        self.lookups: list[str] = []
        self.opened: list[str] = []
        self.any_name: list[str] | None = None
        real_open = outbound_client._open_connection
        real_open_now = outbound_client._open_connection_now
        real_start = aiohttp.connector.aiohappyeyeballs.start_connection

        def resolve_now(host, port):
            self.lookups.append(host)
            if host not in self.names and self.any_name:
                return list(self.any_name)
            answers = self.names[host]
            answer = answers.pop(0) if len(answers) > 1 else answers[0]
            if isinstance(answer, BaseException):
                raise answer
            return list(answer)

        async def resolve(host, port):
            return resolve_now(host, port)

        async def resolve_for_aiohttp(_resolver, host, port=0, family=0):
            return [
                {"hostname": host, "host": address, "port": port, "proto": 0, "flags": 0,
                 "family": socket.AF_INET6 if ":" in address else socket.AF_INET}
                for address in resolve_now(host, port)
            ]

        def open_now(address, port, *args):
            self.opened.append(address)
            if address in self.routes:
                return real_open_now("127.0.0.1", self.routes[address], *args)
            return real_open_now(address, port, *args)

        async def start_connection(addr_infos, **options):
            address = addr_infos[0][4][0]
            self.opened.append(address)
            if address in self.routes:
                addr_infos = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", self.routes[address]))]
            return await real_start(addr_infos, **options)

        async def open_connection(address, port, *args):
            self.opened.append(address)
            if address in self.routes:
                return await real_open("127.0.0.1", self.routes[address], *args)
            return await real_open(address, port, *args)

        monkeypatch.setattr(outbound_client, "_resolve", resolve)
        monkeypatch.setattr(outbound_client, "_open_connection", open_connection)
        monkeypatch.setattr(outbound_client, "_resolve_now", resolve_now)
        monkeypatch.setattr(outbound_client, "_open_connection_now", open_now)
        monkeypatch.setattr(aiohttp.resolver.ThreadedResolver, "resolve", resolve_for_aiohttp)
        monkeypatch.setattr(aiohttp.connector.aiohappyeyeballs, "start_connection", start_connection)


def chat_answer(method: str, path: str, body: bytes) -> tuple[int, dict, bytes]:
    """An OpenAI-compatible server: chat, streamed chat, embeddings and responses."""
    request = json.loads(body or b"{}")
    usage = {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}
    if path.endswith("/embeddings"):
        answer = {"object": "list", "model": "m", "usage": usage,
                  "data": [{"object": "embedding", "index": 0, "embedding": [0.1]}]}
    elif path.endswith("/responses"):
        answer = {
            "id": "resp_1", "object": "response", "created_at": 1, "status": "completed", "model": "m",
            "output": [{"type": "message", "id": "msg_1", "status": "completed", "role": "assistant",
                        "content": [{"type": "output_text", "text": "hi", "annotations": []}]}],
            "usage": {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2},
            "parallel_tool_calls": False, "tool_choice": "auto", "tools": [],
        }
    elif request.get("stream"):
        chunk = {"id": "c", "object": "chat.completion.chunk", "created": 1, "model": "m",
                 "choices": [{"index": 0, "delta": {"role": "assistant", "content": "hi"}, "finish_reason": "stop"}]}
        return 200, {"Content-Type": "text/event-stream"}, f"data: {json.dumps(chunk)}\n\ndata: [DONE]\n\n".encode()
    else:
        answer = {"id": "c", "object": "chat.completion", "created": 1, "model": "m", "usage": usage,
                  "choices": [{"index": 0, "message": {"role": "assistant", "content": "hi"}, "finish_reason": "stop"}]}
    return 200, {"Content-Type": "application/json"}, json.dumps(answer).encode()
