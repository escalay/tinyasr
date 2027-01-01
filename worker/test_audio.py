import tempfile
import unittest
import wave

from server import decode


class UploadTest(unittest.TestCase):
    def test_spooled_upload(self):
        for limit in [100000, 32]:
            with tempfile.SpooledTemporaryFile(max_size=limit) as source:
                with wave.open(source, "wb") as audio:
                    audio.setparams((1, 2, 16000, 16000, "NONE", ""))
                    audio.writeframes(bytes(32000))
                source.seek(0)
                self.assertEqual(len(decode(source)), 16000)
