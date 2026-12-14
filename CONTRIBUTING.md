# Contributing

Pull requests from forks are welcome. Every pull request runs the offline checks.

The `model` check calls a model with this repository's own credentials, so it does not run on a fork: it fails with a message asking a maintainer to bring the branch in. After reading your change, a maintainer pushes your commits as a branch of this repository and opens a pull request from it; your fork's pull request is then closed and the new one carries your commits.
