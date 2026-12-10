import json
import unittest

from pipeline import parse_translation_batch

class TranslationBatchTest(unittest.TestCase):
    def test_valid_batch_keeps_application_ids(self):
        value = {'translations': [{'id': 'b', 'translation': 'Second'}, {'id': 'a', 'translation': 'First'}]}
        self.assertEqual(parse_translation_batch(json.dumps(value), {'a','b'}), {'b':'Second','a':'First'})

    def test_missing_duplicate_unexpected_and_timestamp_fields_are_rejected(self):
        correct = {'id': 'a', 'translation': 'First'}
        for rows in ([correct], [correct, correct], [correct, {'id':'c','translation':'Else'}],
                     [correct, {'id':'b','translation':'Second','time':2}],
                     [correct, {'id':'b','translation':'00:00 --> 00:01'}]):
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                parse_translation_batch(json.dumps({'translations':rows}), {'a','b'})


class ProviderTransportTest(unittest.TestCase):
    def test_timeout_and_rate_limit_are_logged_without_retry_or_body(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from urllib.error import HTTPError
        from pipeline import open_freemodel

        for error in (TimeoutError(), HTTPError('https://freemodel.in/v1/models',429,'limited',{},None)):
            class FailingTransport:
                def open(self, request, timeout):
                    self_request = request
                    assert self_request.full_url == 'https://freemodel.in/v1/models'
                    assert timeout == 60
                    raise error

            with self.subTest(error=type(error).__name__), TemporaryDirectory() as directory:
                path = Path(directory)
                env = path/'config'
                env.write_text('FREEMODEL_API_KEY=example\nFREEMODEL_BASE_URL=https://freemodel.in/v1\n')
                call, ledger, _ = open_freemodel(env, path, FailingTransport())
                with self.assertRaises(SystemExit):
                    call('/models')
                self.assertEqual(len(ledger),1)
                self.assertEqual(ledger[0]['error'],type(error).__name__)
                self.assertNotIn('example',(path/'usage.json').read_text())
                if isinstance(error,HTTPError):
                    self.assertEqual(ledger[0]['http_status'],429)

class RuntimeCommandTest(unittest.TestCase):
    def test_group_passes_two_windows_to_one_checkpoint(self):
        from pathlib import Path
        from types import SimpleNamespace
        from pipeline import whisper_command

        options = SimpleNamespace(whisper=Path('whisper-cli'),weights=Path('turbo.bin'),language='tr')
        targets = [Path('window-0'), Path('window-1')]
        command = whisper_command(options, targets)
        self.assertEqual(command.count('-m'),1)
        self.assertEqual(command.count('-f'),2)
        self.assertIn('window-1.wav',command)
        options.weights = Path('large.bin')
        switched = whisper_command(options, targets)
        self.assertIn('large.bin',switched)
        self.assertNotIn('turbo.bin',switched)

class RecognitionReviewTest(unittest.TestCase):
    def test_suspicious_edges_are_flagged_without_deleting_text(self):
        from pipeline import flag_turkish_edge_cues
        cues = [{'tr':'İzlediğiniz için teşekkür ederim.'}, {'tr':'Örnek konu.'}, {'tr':'Altyazı M.K.'}]
        flag_turkish_edge_cues(cues)
        self.assertIn('review_flags',cues[0])
        self.assertIn('review_flags',cues[2])
        self.assertNotIn('review_flags',cues[1])
        self.assertEqual(len(cues),3)

class TimingProvenanceTest(unittest.TestCase):
    def test_padding_shifts_inference_origin_without_extending_allowed_speech(self):
        from pipeline import resolve_timing
        args = (900,1000,2000,0,3000)
        self.assertEqual(resolve_timing(200,850,*args,False),(1100,1750,'whisper-window-offset'))
        self.assertIsNone(resolve_timing(50,850,*args,False))
        self.assertEqual(resolve_timing(50,850,*args,True),(1000,2000,'activity-window-estimate'))
        self.assertIsNone(resolve_timing(200,850,900,1000,2000,1200,3000,True))
        self.assertIsNone(resolve_timing(0.5,850,*args,True))

class StudioBridgeTest(unittest.TestCase):
    def test_pipe_translates_without_provider_credentials_or_timing(self):
        from contextlib import redirect_stdout
        from io import StringIO
        from unittest.mock import patch
        from pipeline import StudioBridgeTranslationProvider

        bridge = StudioBridgeTranslationProvider(None, None)
        out = StringIO()
        result = {'translations': [{'id': 'cue-7', 'translation': 'Welcome.'}]}
        cues = [{'id': 'cue-7', 'text': 'Hoş geldiniz.'}]
        with patch("sys.stdin", StringIO(json.dumps(result) + "\n")), redirect_stdout(out):
            translated = bridge.complete("saved", "", cues)
        self.assertEqual(json.loads(out.getvalue()), {'studio_translate': {'cues': cues}})
        self.assertEqual(parse_translation_batch(translated, {'cue-7'}), {'cue-7': 'Welcome.'})
        self.assertEqual(len(bridge.ledger), 1)
        self.assertIsNone(bridge.billed_tokens())

    def test_over_budget_job_sends_no_batches(self):
        from contextlib import redirect_stdout
        from io import StringIO
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        from pipeline import main

        cues = [{"id": f"cue-{i}", "tr": "Örnek."} for i in range(61)]
        output = StringIO()
        with TemporaryDirectory() as directory, redirect_stdout(output):
            args = ["pipeline.py", "input", directory, "whisper", "weights", "unused",
                    "--model", "saved", "--provider", "studio-bridge"]
            with patch("sys.argv", args), patch("pipeline.recognize", return_value=(cues, 3, 0, 0, 0, {})):
                with self.assertRaisesRegex(SystemExit, "cue budget reached"):
                    main()
        self.assertNotIn("studio_translate", output.getvalue())

    def test_pipe_failure_closes_saved_mode(self):
        from contextlib import redirect_stdout
        from io import StringIO
        from unittest.mock import patch
        from pipeline import StudioBridgeTranslationProvider

        bridge = StudioBridgeTranslationProvider(None, None)
        with patch("sys.stdin", StringIO('{"error":"Translation unavailable"}\n')), redirect_stdout(StringIO()):
            with self.assertRaisesRegex(SystemExit, "Studio bridge rejected"):
                bridge.complete("saved", "", [{'id': 'cue-7', 'text': 'Örnek.'}])


if __name__ == '__main__':
    unittest.main()
