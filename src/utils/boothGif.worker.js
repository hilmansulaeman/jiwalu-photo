import { encodeBoothGif } from './boothGifEncoding.js';
self.onmessage = ({ data }) => {
  try {
    const result = encodeBoothGif(data);
    self.postMessage({ result }, [result]);
  } catch {
    self.postMessage({ error: true });
  }
};
