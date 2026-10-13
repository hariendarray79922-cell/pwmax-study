export default function AccessUnavailablePage() {
  return (
    <main style={{minHeight:"100dvh",display:"grid",placeItems:"center",background:"#f6f9ff",fontFamily:"system-ui",padding:22,color:"#182744"}}>
      <section style={{maxWidth:470,background:"white",padding:30,borderRadius:18,border:"1px solid #d9e4f5",textAlign:"center"}}>
        <h1 style={{fontSize:26}}>Access check temporarily unavailable</h1>
        <p style={{lineHeight:1.65,color:"#63718b"}}>Your saved access has not been changed. The VPS verifier is temporarily unavailable, so access isn't granted without verification. Please retry shortly.</p>
        <a href="/study" style={{display:"block",padding:14,borderRadius:10,background:"#1769ed",color:"white",textDecoration:"none",fontWeight:700}}>Retry Study</a>
        <a href="/key" style={{display:"inline-block",marginTop:18,color:"#2563c1"}}>Open access page</a>
      </section>
    </main>
  );
}
