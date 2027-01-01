using JrTv;
using Microsoft.AspNetCore.Mvc;

namespace JrTv.Controllers;

[ApiController]
[Route("api/community")]
public class CommunityController : ControllerBase
{
    private readonly CommunityAppService _community;
    public CommunityController(CommunityAppService community) => _community = community;

    [HttpGet("events")]
    public Task<List<EventDto>> GetEvents([FromQuery] bool includeDrafts = false) => _community.GetEventsAsync(includeDrafts);

    [HttpGet("events/{slug}")]
    public Task<EventDto> GetEvent(string slug) => _community.GetEventBySlugAsync(slug);

    [HttpPost("events")]
    public Task<EventDto> SaveEvent([FromBody] SaveEventDto input) => _community.SaveEventAsync(input);

    [HttpDelete("events/{id:guid}")]
    public Task DeleteEvent(Guid id) => _community.DeleteEventAsync(id);

    [HttpGet("events/{id:guid}/counts")]
    public Task<EventRegistrationCountsDto> GetCounts(Guid id) => _community.GetEventRegistrationCountsAsync(id);

    [HttpPost("events/register")]
    public Task<EventRegistrationDto?> Register([FromBody] RegisterEventDto input) => _community.RegisterForEventAsync(input);

    [HttpGet("events/{eventId:guid}/registrations")]
    public Task<List<EventRegistrationDto>> GetRegistrations(Guid eventId) => _community.GetEventRegistrationsAsync(eventId);

    [HttpPost("registrations/{id:guid}/cancel")]
    public Task CancelRegistration(Guid id) => _community.CancelEventRegistrationAsync(id);

    [HttpGet("my-registrations")]
    public Task<List<EventRegistrationDto>> MyRegistrations() => _community.GetMyEventRegistrationsAsync();

    [HttpPost("my-registrations/{id:guid}/cancel")]
    public Task CancelMyRegistration(Guid id) => _community.CancelMyEventRegistrationAsync(id);

    [HttpPost("prayer")]
    public Task<bool> SubmitPrayer([FromBody] SubmitPrayerRequestDto input) => _community.SubmitPrayerRequestAsync(input);

    [HttpGet("prayer/mine")]
    public Task<List<PrayerRequestDto>> MyPrayer() => _community.GetMyPrayerRequestsAsync();

    [HttpDelete("prayer/mine/{id:guid}")]
    public Task WithdrawPrayer(Guid id) => _community.WithdrawPrayerRequestAsync(id);

    [HttpGet("admin/prayer")]
    public Task<List<PrayerRequestDto>> AdminPrayer([FromQuery] PrayerStatus? status = null) => _community.GetPrayerRequestsAsync(status);

    [HttpPut("admin/prayer/{id:guid}")]
    public Task<PrayerRequestDto> UpdatePrayer(Guid id, [FromBody] UpdatePrayerRequestDto input) => _community.UpdatePrayerRequestAsync(id, input);

    [HttpGet("admin/prayer/{id:guid}/notes")]
    public Task<List<PrayerNoteDto>> GetPrayerNotes(Guid id) => _community.GetPrayerNotesAsync(id);

    [HttpPost("admin/prayer/{id:guid}/notes")]
    public Task<PrayerNoteDto> AddPrayerNote(Guid id, [FromBody] CreatePrayerNoteDto input) => _community.AddPrayerNoteAsync(id, input);

    [HttpDelete("admin/prayer-notes/{id:guid}")]
    public Task DeletePrayerNote(Guid id) => _community.DeletePrayerNoteAsync(id);

    [HttpGet("testimonies")]
    public Task<List<PublicTestimonyDto>> PublicTestimonies() => _community.GetPublicTestimoniesAsync();

    [HttpPost("testimonies")]
    public Task<bool> SubmitTestimony([FromBody] SubmitTestimonyDto input) => _community.SubmitTestimonyAsync(input);

    [HttpGet("testimonies/mine")]
    public Task<List<TestimonyDto>> MyTestimonies() => _community.GetMyTestimoniesAsync();

    [HttpDelete("testimonies/mine/{id:guid}")]
    public Task WithdrawTestimony(Guid id) => _community.WithdrawTestimonyAsync(id);

    [HttpGet("admin/testimonies")]
    public Task<List<TestimonyDto>> AdminTestimonies([FromQuery] TestimonyStatus? status = null) => _community.GetTestimoniesForModerationAsync(status);

    [HttpPut("admin/testimonies/{id:guid}")]
    public Task<TestimonyDto> ModerateTestimony(Guid id, [FromBody] ModerateTestimonyDto input) => _community.ModerateTestimonyAsync(id, input);

    [HttpDelete("admin/testimonies/{id:guid}")]
    public Task DeleteTestimony(Guid id) => _community.DeleteTestimonyAsync(id);
}
