"""Unpiece: keep private details out of AI prompts. Runs locally, no network."""
from .core import detect, redact, restore, analyze, detect_quasi, generalise, assess_mosaic

__version__ = "0.1.2"
__all__ = ["detect", "redact", "restore", "analyze", "detect_quasi", "generalise", "assess_mosaic"]
