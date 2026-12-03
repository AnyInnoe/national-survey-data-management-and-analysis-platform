import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def mark_completed_interviews_pending(apps, schema_editor):
    Interview = apps.get_model("data_collection", "Interview")
    Interview.objects.filter(status="completed").update(review_status="pending")


class Migration(migrations.Migration):

    dependencies = [
        ("data_collection", "0007_fieldteam_fieldassignment_and_more"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="interview",
            name="review_status",
            field=models.CharField(
                choices=[
                    ("not_submitted", "Not submitted"),
                    ("pending", "Pending review"),
                    ("approved", "Approved"),
                    ("needs_revision", "Needs revision"),
                ],
                default="not_submitted",
                max_length=20,
            ),
        ),
        migrations.AddField(
            model_name="interview",
            name="review_note",
            field=models.TextField(blank=True),
        ),
        migrations.AddField(
            model_name="interview",
            name="reviewed_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="interview",
            name="reviewed_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="reviewed_interviews",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.CreateModel(
            name="InterviewReview",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                (
                    "decision",
                    models.CharField(
                        choices=[
                            ("approved", "Approved"),
                            ("needs_revision", "Needs revision"),
                        ],
                        max_length=20,
                    ),
                ),
                ("note", models.TextField(blank=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                (
                    "interview",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="reviews",
                        to="data_collection.interview",
                    ),
                ),
                (
                    "reviewer",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="interview_review_events",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ["-created_at", "-pk"],
            },
        ),
        migrations.RunPython(mark_completed_interviews_pending, migrations.RunPython.noop),
    ]
