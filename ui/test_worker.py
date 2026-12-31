import unittest
from unittest.mock import patch
import worker


class TestDraft(unittest.TestCase):
    @patch("worker.httpx.post")
    def test_review_before_submission(self, post):
        request = {"details":{"number":"1", "date":"2026-01-01"},
                   "documents":[{"kind":"IA","pages":[{"reviewed":False,"text":"test"}]}]}
        with self.assertRaises(ValueError):
            worker.draft(request, "fake-key")
        post.assert_not_called()

    @patch("worker.httpx.post")
    def test_all_reviewed_pages_and_revision(self, post):
        post.return_value.json.return_value = {"choices":[{"finish_reason":"stop","message":{"content":"मसौदा"}}]}
        request = {"details":{"number":"1","date":"2026-01-01"},
                   "documents":[{"kind":"IA","pages":[{"reviewed":True,"text":"first"}]},
                                {"kind":"reply","pages":[{"reviewed":True,"text":"second"}]}],
                   "revision":{"draft":"old draft","notes":["revise"]}}
        self.assertEqual(worker.draft(request, "fake-key"),"मसौदा")
        body = post.call_args.kwargs["json"]
        self.assertFalse(body["store"])
        self.assertNotIn("fake-key",str(body))
        self.assertEqual(worker.json.loads(body["messages"][1]["content"]), request)

    @patch("worker.httpx.post")
    def test_image(self, post):
        post.return_value.json.return_value = {"choices":[{"finish_reason":"stop","message":{"content":"page"}}]}
        data = worker.BytesIO()
        worker.Image.new("RGB",(40,40)).save(data,format="PNG")
        self.assertEqual(worker.transcribe(data,"fake-key"),"page")
        self.assertIn("data:image/jpeg;base64,",str(post.call_args.kwargs["json"]))

    @patch("worker.httpx.post")
    def test_missing_key(self, post):
        with self.assertRaises(ValueError):
            worker.complete("", "prompt", "test")
        post.assert_not_called()
