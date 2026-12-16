<?php

declare(strict_types=1);

namespace App\Service;

use App\Dto\TaskInput;
use App\Entity\Task;
use App\Entity\User;
use App\Enum\TaskPriority;
use App\Enum\TaskStatus;
use Doctrine\ORM\EntityManagerInterface;

/**
 * Écritures sur les tâches. Reçoit des entrées déjà validées ;
 * le propriétaire est toujours celui passé en paramètre, jamais une donnée de la requête.
 */
final readonly class TaskManager
{
    public function __construct(private EntityManagerInterface $em)
    {
    }

    public function create(User $owner, TaskInput $input): Task
    {
        \assert(\is_string($input->title));
        $task = new Task($owner, $input->title);
        $this->apply($task, $input);
        $this->em->persist($task);
        $this->em->flush();

        return $task;
    }

    public function update(Task $task, TaskInput $input): void
    {
        $this->apply($task, $input);
        $this->em->flush();
    }

    public function delete(Task $task): void
    {
        $this->em->remove($task);
        $this->em->flush();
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
