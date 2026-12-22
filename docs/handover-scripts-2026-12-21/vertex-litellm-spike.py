import asyncio, json, sys, httpx, litellm, os
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives import serialization as s
import google.oauth2.service_account as sa
pem=rsa.generate_private_key(65537,2048).private_bytes(s.Encoding.PEM,s.PrivateFormat.PKCS8,s.NoEncryption()).decode()
cred={"type":"service_account","project_id":"proj-one","private_key_id":"k","private_key":pem,"client_email":"gw@proj-one.iam.gserviceaccount.com","client_id":"1","token_uri":"https://oauth2.googleapis.com/token"}
n=[0]
def refresh(self, request):
    import datetime
    n[0]+=1; self.token="tok%d"%n[0]; self.expiry=datetime.datetime.utcnow()+datetime.timedelta(hours=1)
sa.Credentials.refresh=refresh
seen=[]
def ok(req):
    seen.append((req.method,str(req.url),req.headers.get("authorization"),bool(req.headers.get("x-goog-api-key"))))
    u=str(req.url)
    if "anthropic" in u:
        if "stream" in u:
            ev=[("message_start",{"type":"message_start","message":{"id":"m","type":"message","role":"assistant","content":[],"model":"claude-sonnet-5","stop_reason":None,"usage":{"input_tokens":1000,"output_tokens":1}}}),("content_block_start",{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}),("content_block_delta",{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hi"}}),("content_block_stop",{"type":"content_block_stop","index":0}),("message_delta",{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":1000}}),("message_stop",{"type":"message_stop"})]
            return httpx.Response(200,headers={"content-type":"text/event-stream"},text="".join(f"event: {a}\ndata: {json.dumps(b)}\n\n" for a,b in ev))
        return httpx.Response(200,json={"id":"m","type":"message","role":"assistant","model":"claude-sonnet-5","content":[{"type":"text","text":"hi"}],"stop_reason":"end_turn","usage":{"input_tokens":1000,"output_tokens":1000}})
    if "predict" in u or "embedContent" in u:
        return httpx.Response(200,json={"predictions":[{"embeddings":{"values":[0.1],"statistics":{"token_count":1000}}}],"embedding":{"values":[0.1]},"usageMetadata":{"promptTokenCount":1000}})
    body={"candidates":[{"content":{"role":"model","parts":[{"text":"hi"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":1000,"candidatesTokenCount":1000,"totalTokenCount":2000}}
    if "stream" in u: return httpx.Response(200,headers={"content-type":"text/event-stream"},text="data: "+json.dumps(body)+"\n\n")
    return httpx.Response(200,json=body)
async def asend(self, request, **k):
    r=ok(request); r.request=request; await r.aread() if False else None; return r
httpx.AsyncClient.send=asend
sys.path.insert(0, os.path.expanduser("~/verifywise-vertex/AIGateway/src"))
from services.cost_service import estimate_prompt_cost
async def main():
    msgs=[{"role":"user","content":"hello"}]
    for m in ([sys.argv[1]] if sys.argv[1]!="embed" else []):
        for loc in ["northamerica-northeast1","global","us"]:
            for st in (False,True):
                seen.clear()
                kw=dict(model=m,messages=msgs,vertex_project="proj-two",vertex_location=loc,vertex_credentials=json.dumps(cred),drop_params=True,timeout=20)
                if st: kw.update(stream=True,stream_options={"include_usage":True})
                try:
                    r=await litellm.acompletion(**kw)
                    if st:
                        last=None; us=None
                        async for c in r: last=c; us=getattr(c,"usage",None) or us
                        try: cost=litellm.completion_cost(completion_response=last)
                        except Exception as e: cost="ERR "+str(e)[:80]
                        print(m,loc,"stream",seen[0][1:],"usage",us and (us.prompt_tokens,us.completion_tokens),cost,last.model)
                    else: print(m,loc,"plain",seen[0][1:],litellm.completion_cost(completion_response=r),r.model)
                except Exception as e: print(m,loc,st,"FAIL",type(e).__name__,str(e)[:300],seen[:1])
        print(' estimate',estimate_prompt_cost(m,msgs,1000))
    for m in [] if sys.argv[1]!="embed" else ["vertex_ai/text-embedding-005","vertex_ai/gemini-embedding-001","vertex_ai/gemini-embedding-2"]:
        seen.clear()
        try:
            r=await litellm.aembedding(model=m,input=["a"],vertex_project="proj-two",vertex_location="northamerica-northeast1",vertex_credentials=json.dumps(cred)); print(m,seen,litellm.completion_cost(completion_response=r))
        except Exception as e: print(m,"FAIL",type(e).__name__,str(e)[:300],seen)
    print("refreshes",n[0])
asyncio.run(main())
