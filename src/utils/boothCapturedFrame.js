// An accepted set of poses can be completed without saving a Wi-Fi gallery.
// Record only the frame reference on the same local service; no assets or
// contacts are uploaded, and an unavailable checkpoint never interrupts photos.
export async function recordBoothCapturedFrame(session,frame) {
  if (!session?.id || !session?.customerToken || !/^custom_[A-Za-z0-9_-]{1,121}$/.test(frame?.frameId || '')) return;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(),2500);
  try {
    await fetch('/api/sessions/' + encodeURIComponent(session.id) + '/captured-frame',{
      method:'PUT',mode:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal,
      headers:{'Content-Type':'application/json','X-Session-Token':session.customerToken},
      body:JSON.stringify({frameId:frame.frameId,frameName:frame.name}),
    });
  } catch { /* The transaction displays only metadata the backend recorded. */ }
  finally { clearTimeout(timer); }
}
