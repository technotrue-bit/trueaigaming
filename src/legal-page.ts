// Flag Pop iPhone privacy and support pages: wires the floating Feedback button, same as the game pages.
import { attachFeedback } from './feedback';

const feedback = document.getElementById('feedback');
if (feedback instanceof HTMLButtonElement) attachFeedback(feedback);
