<?php

declare(strict_types=1);

namespace App\Service;

use App\Dto\TaskInput;
use App\Entity\Label;
use App\Entity\Task;
use App\Entity\User;
use App\Enum\TaskPriority;
use App\Enum\TaskStatus;
use App\Exception\TaskNoLongerExistsException;
use App\Exception\UnknownLabelException;
use App\Repository\LabelRepository;
use Doctrine\DBAL\Exception\ForeignKeyConstraintViolationException;
use Doctrine\DBAL\Exception\RetryableException;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\Persistence\ManagerRegistry;

/**
 * Écritures sur les tâches. Reçoit des entrées déjà validées ;
 * le propriétaire est toujours celui passé en paramètre, jamais une donnée de la requête.
 */
final readonly class TaskManager
{
    public function __construct(
        private EntityManagerInterface $em,
        private ManagerRegistry $registry,
        private LabelRepository $labels,
    ) {
    }

    /** @throws UnknownLabelException avant toute écriture, ou si une étiquette disparaît pendant l'écriture */
    public function create(User $owner, TaskInput $input): Task
    {
        \assert(\is_string($input->title));
        $labels = $this->resolveLabels($owner, $input);

        $task = new Task($owner, $input->title);
        $this->apply($task, $input);
        if (null !== $labels) {
            $task->replaceLabels($labels);
        }

        try {
            $this->em->wrapInTransaction(function () use ($task): void {
                $this->em->persist($task);
                $this->em->flush();
            });
        } catch (ForeignKeyConstraintViolationException $e) {
            // Étiquette supprimée entre la vérification et l'écriture : la transaction est annulée.
            // Sans `labelIds`, aucune étiquette n'est écrite : la violation a une autre cause, on la laisse remonter.
            if (null === $labels) {
                throw $e;
            }
            $this->registry->resetManager();

            throw new UnknownLabelException();
        }

        return $task;
    }

    /**
     * Avec `labelIds`, le remplacement se fait sous verrou de la ligne de la tâche : les remplacements
     * simultanés passent l'un après l'autre, l'ensemble final est celui d'une seule demande.
     * Renvoie la tâche à présenter : après un interblocage, c'est une instance rechargée.
     *
     * @throws UnknownLabelException
     * @throws TaskNoLongerExistsException si la tâche a été supprimée pendant la requête
     */
    public function update(Task $task, TaskInput $input): Task
    {
        $labels = $this->resolveLabels($task->getOwner(), $input);
        if (null === $labels) {
            $this->apply($task, $input);
            $this->em->flush();

            return $task;
        }

        $taskId = (int) $task->getId();
        try {
            try {
                $this->replaceUnderLock($task, $input, $labels);
            } catch (RetryableException) {
                // Interblocage avec la suppression d'une étiquette : la transaction est annulée, un seul nouvel
                // essai (même modèle que la suppression de compte). Un second échec reste une erreur 500.
                $this->registry->resetManager();
                $task = $this->em->find(Task::class, $taskId);
                if (null === $task) {
                    throw new TaskNoLongerExistsException();
                }
                $labels = $this->resolveLabels($task->getOwner(), $input);
                \assert(null !== $labels);
                $this->replaceUnderLock($task, $input, $labels);
            }
        } catch (ForeignKeyConstraintViolationException) {
            $this->registry->resetManager();

            throw new UnknownLabelException();
        } catch (TaskNoLongerExistsException $e) {
            $this->registry->resetManager();

            throw $e;
        }

        return $task;
    }

    /**
     * @param list<Label> $labels
     *
     * @throws TaskNoLongerExistsException
     */
    private function replaceUnderLock(Task $task, TaskInput $input, array $labels): void
    {
        $this->em->wrapInTransaction(function () use ($task, $input, $labels): void {
            // Le verrou est pris en SQL pour savoir si la ligne existe encore ; `EntityManager::lock` ne le dit pas.
            $found = $this->em->getConnection()->fetchOne('SELECT id FROM task WHERE id = ? FOR UPDATE', [$task->getId()]);
            if (false === $found) {
                throw new TaskNoLongerExistsException();
            }

            $this->apply($task, $input);
            $task->replaceLabels($labels);
            $this->em->flush();
        });
    }

    public function delete(Task $task): void
    {
        $this->em->remove($task);
        $this->em->flush();
    }

    /**
     * null : `labelIds` absent, étiquettes inchangées. Sinon les étiquettes du propriétaire ;
     * s'il en manque une (inexistante, supprimée ou d'autrui), c'est la même erreur.
     *
     * @return list<Label>|null
     *
     * @throws UnknownLabelException
     */
    private function resolveLabels(User $owner, TaskInput $input): ?array
    {
        if (!$input->labelIdsProvided) {
            return null;
        }

        $ids = $input->distinctLabelIds();
        $found = $this->labels->findOwnedByIds($owner, $ids);
        if (\count($found) !== \count($ids)) {
            throw new UnknownLabelException();
        }

        return $found;
    }

    private function apply(Task $task, TaskInput $input): void
    {
        \assert(\is_string($input->title) && \is_string($input->status) && \is_string($input->priority));
        \assert(null === $input->description || \is_string($input->description));
        \assert(null === $input->dueDate || \is_string($input->dueDate));

        $dueDate = null === $input->dueDate ? null : \DateTimeImmutable::createFromFormat('!Y-m-d', $input->dueDate);
        \assert(false !== $dueDate);

        $task->setTitle($input->title)
            ->setDescription($input->description)
            ->setStatus(TaskStatus::from($input->status))
            ->setPriority(TaskPriority::from($input->priority))
            ->setDueDate($dueDate);
    }
}
