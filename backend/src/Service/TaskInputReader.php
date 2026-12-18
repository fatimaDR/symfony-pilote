<?php

declare(strict_types=1);

namespace App\Service;

use App\Dto\TaskInput;
use App\Entity\Task;

/**
 * Construit un TaskInput depuis un objet JSON. Seuls les six champs connus sont lus :
 * tout autre champ (owner, id, ...) est ignoré, sans erreur.
 */
final readonly class TaskInputReader
{
    /** Création : un champ absent prend sa valeur par défaut, un champ présent (même null) est contrôlé. */
    public function forCreation(\stdClass $data): TaskInput
    {
        return $this->merge(new TaskInput(), $data);
    }

    /** Modification partielle : on part de la tâche, les champs présents la remplacent. */
    public function forUpdate(\stdClass $data, Task $task): TaskInput
    {
        $current = new TaskInput(
            $task->getTitle(),
            $task->getDescription(),
            $task->getStatus()->value,
            $task->getPriority()->value,
            $task->getDueDate()?->format('Y-m-d'),
        );

        return $this->merge($current, $data);
    }

    private function merge(TaskInput $base, \stdClass $data): TaskInput
    {
        return new TaskInput(
            property_exists($data, 'title') ? $data->title : $base->title,
            property_exists($data, 'description') ? $data->description : $base->description,
            property_exists($data, 'status') ? $data->status : $base->status,
            property_exists($data, 'priority') ? $data->priority : $base->priority,
            property_exists($data, 'dueDate') ? $data->dueDate : $base->dueDate,
            property_exists($data, 'labelIds') ? $data->labelIds : null,
            property_exists($data, 'labelIds'),
        );
    }
}
