import os
import unittest
from unittest.mock import patch

from backend.agent_service import build_client_and_model


class BuildClientAndModelTests(unittest.TestCase):
    def test_blank_openai_model_uses_default(self) -> None:
        with patch("backend.agent_service.OpenAI"), patch.dict(
            os.environ,
            {
                "LLM_PROVIDER": "openai",
                "OPENAI_API_KEY": "test-key",
                "OPENAI_MODEL": "",
            },
            clear=True,
        ):
            _, model = build_client_and_model()

        self.assertEqual(model, "gpt-4o-mini")

    def test_blank_ollama_model_uses_default(self) -> None:
        with patch("backend.agent_service.OpenAI"), patch.dict(
            os.environ, {"LLM_PROVIDER": "ollama", "OLLAMA_MODEL": ""}, clear=True
        ):
            _, model = build_client_and_model()

        self.assertEqual(model, "qwen2.5:7b")

    def test_blank_openrouter_model_uses_default(self) -> None:
        with patch("backend.agent_service.OpenAI"), patch.dict(
            os.environ,
            {
                "LLM_PROVIDER": "openrouter",
                "OPENROUTER_API_KEY": "test-key",
                "OPENROUTER_MODEL": "",
            },
            clear=True,
        ):
            _, model = build_client_and_model()

        self.assertEqual(model, "baidu/ernie-5.5-flash-preview:free")


if __name__ == "__main__":
    unittest.main()
