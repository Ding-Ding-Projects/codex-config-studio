# Vocabulary currency lock

The public repository stores only the method for checking whether a maintainer’s external private instruction dictionary is current. It never stores the dictionary or its expected digest.

`node scripts/check-vocabulary.mjs` looks for a private source outside the checkout. When no source exists, an ordinary public contributor is allowed to build and the command explains the skip. When a source exists, the command derives the vocabulary-section digest at run time and compares it with a lock file stored beside that private source. Missing, malformed, or stale locks fail closed.

`node scripts/check-vocabulary.mjs --lock` updates the external lock after the maintainer has reviewed a dictionary change. `--self-test` exercises skip, lock, pass, mismatch, malformed-lock, candidate-order, and section-boundary behavior entirely in a temporary directory.

The root build script invokes the check after dependency bootstrap, and the repository’s optional pre-push hook invokes the same check. The mechanism proves possession and currency only; it cannot observe or prove the language used in a conversation.
