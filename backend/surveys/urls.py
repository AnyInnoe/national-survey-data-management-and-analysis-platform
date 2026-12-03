from rest_framework.routers import DefaultRouter

from data_collection.views import (
    FieldAssignmentViewSet,
    FieldTeamViewSet,
    GeographyAreaViewSet,
    HouseholdViewSet,
    InterviewViewSet,
    RespondentViewSet,
    SamplingUnitViewSet,
)
from .views import (
    QuestionOptionViewSet,
    QuestionViewSet,
    QuestionnaireSectionViewSet,
    QuestionnaireViewSet,
    SurveyMembershipViewSet,
    SurveyViewSet,
)

router = DefaultRouter()
router.register("surveys", SurveyViewSet, basename="survey")
router.register("survey-memberships", SurveyMembershipViewSet, basename="survey-membership")
router.register("questionnaires", QuestionnaireViewSet, basename="questionnaire")
router.register(
    "questionnaire-sections",
    QuestionnaireSectionViewSet,
    basename="questionnaire-section",
)
router.register("questions", QuestionViewSet, basename="question")
router.register("question-options", QuestionOptionViewSet, basename="question-option")
router.register("households", HouseholdViewSet, basename="household")
router.register("geography-areas", GeographyAreaViewSet, basename="geography-area")
router.register("field-teams", FieldTeamViewSet, basename="field-team")
router.register("field-assignments", FieldAssignmentViewSet, basename="field-assignment")
router.register("sampling-units", SamplingUnitViewSet, basename="sampling-unit")
router.register("respondents", RespondentViewSet, basename="respondent")
router.register("interviews", InterviewViewSet, basename="interview")

urlpatterns = router.urls
